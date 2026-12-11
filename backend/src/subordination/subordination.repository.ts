import { Injectable } from '@nestjs/common'
import { NeogmaService } from '@neogma/nest'
import type { Runnable } from 'neogma'
import { compareSequentialIds, retryOnWriteConflict } from '../database/next-id'
import { TAKE_STRUCTURE_LOCK } from '../database/structure-lock'
import { runUpsertBatches, UpsertCounts } from '../database/upsert-batches'
import { Entity } from '../entities/entity'
import { ENTITY_LABEL, SUBORDINATE_TO } from '../entities/entity.node'
import { Subordinate, SubordinateScope } from './subordinate'

/**
 * Checks and makes the change in one statement, so a concurrent Entity
 * delete either happens entirely before it (not found) or conflicts with it
 * (retried). Replacing the old link keeps at most one superior.
 */
const SET_SUPERIOR = `
  OPTIONAL MATCH (e:${ENTITY_LABEL} {entityId: $entityId})
  OPTIONAL MATCH (s:${ENTITY_LABEL} {entityId: $superiorId})
  WITH e, s,
       CASE
         WHEN e IS NULL THEN 'entity-not-found'
         WHEN s IS NULL THEN 'superior-not-found'
         WHEN e = s OR EXISTS { (s)-[:${SUBORDINATE_TO}*1..]->(e) } THEN 'would-create-loop'
         ELSE 'set'
       END AS outcome
  CALL (e, s, outcome) {
    WITH e, s WHERE outcome = 'set'
    OPTIONAL MATCH (e)-[old:${SUBORDINATE_TO}]->()
    DELETE old
    WITH DISTINCT e, s
    CREATE (e)-[:${SUBORDINATE_TO}]->(s)
  }
  RETURN outcome
`

const CLEAR_SUPERIOR = `
  MATCH (e:${ENTITY_LABEL} {entityId: $entityId})
  OPTIONAL MATCH (e)-[old:${SUBORDINATE_TO}]->()
  DELETE old
  RETURN DISTINCT e.entityId AS entityId
`

/**
 * The superiors above the Entity, nearest first. With valid data there is one
 * chain. If hand-loaded data gives an Entity several superiors, the longest
 * chain is returned (ties broken by the IDs along it); an Entity caught in a
 * hand-loaded loop has no top and gets an empty chain.
 */
const CHAIN_OF_COMMAND = `
  MATCH (e:${ENTITY_LABEL} {entityId: $entityId})
  OPTIONAL MATCH path = (e)-[:${SUBORDINATE_TO}*1..]->(top:${ENTITY_LABEL})
  WHERE NOT (top)-[:${SUBORDINATE_TO}]->()
  WITH e, path ORDER BY length(path) DESC, [n IN nodes(path) | n.entityId] ASC LIMIT 1
  RETURN [n IN coalesce(nodes(path)[1..], []) | n {.entityId, .name}] AS chain
`

const DIRECT_SUBORDINATES = `
  MATCH (e:${ENTITY_LABEL} {entityId: $entityId})
  OPTIONAL MATCH (sub:${ENTITY_LABEL})-[:${SUBORDINATE_TO}]->(e)
  WITH e, collect(sub {.entityId, .name, superiorId: e.entityId}) AS subordinates
  RETURN subordinates
`

/**
 * Every Entity below, each with the ID of its superior. If hand-loaded data
 * gives one several superiors, a superior inside this subtree is used, so a
 * client can always build the tree; the Entity itself is never included even
 * if hand-loaded data has a loop through it.
 */
const ALL_SUBORDINATES = `
  MATCH (e:${ENTITY_LABEL} {entityId: $entityId})
  OPTIONAL MATCH (sub:${ENTITY_LABEL})-[:${SUBORDINATE_TO}*1..]->(e)
  WHERE sub <> e
  WITH e, collect(DISTINCT sub) AS subs
  RETURN [sub IN subs | sub {
    .entityId, .name,
    superiorId: head([
      (sub)-[:${SUBORDINATE_TO}]->(superior)
      WHERE superior = e OR superior IN subs | superior.entityId
    ])
  }] AS subordinates
`

/**
 * Sets each row's superior, replacing any other. Both Entities must exist;
 * `matched` shows if one vanished. A link already in place is left alone,
 * and the Entities whose superior changed are returned for the loop check.
 */
const SET_SUPERIORS = `
  UNWIND $rows AS row
  MATCH (e:${ENTITY_LABEL} {entityId: row.entityId})
  MATCH (s:${ENTITY_LABEL} {entityId: row.superiorId})
  OPTIONAL MATCH (e)-[old:${SUBORDINATE_TO}]->(previous)
  WITH e, s, collect(old) AS olds, collect(previous) AS previous
  WITH e, s, olds, size(olds) = 0 AS isNew, previous = [s] AS alreadySet
  CALL (e, s, olds, alreadySet) {
    WITH e, s, olds WHERE NOT alreadySet
    FOREACH (old IN olds | DELETE old)
    CREATE (e)-[:${SUBORDINATE_TO}]->(s)
  }
  RETURN count(*) AS matched,
         sum(CASE WHEN isNew THEN 1 ELSE 0 END) AS created,
         sum(CASE WHEN NOT isNew AND NOT alreadySet THEN 1 ELSE 0 END) AS updated,
         collect(CASE WHEN NOT alreadySet THEN e.entityId END) AS changed
`

/**
 * Which of the new links close a loop: placing e under s does if s can
 * already reach e by going up. Any new loop must use a new link, so loops
 * loaded by hand earlier don't reject an upload that leaves them alone.
 * shortestPath searches breadth-first, so many superiors stay cheap.
 */
const LINKS_CLOSING_LOOPS = `
  UNWIND $entityIds AS entityId
  MATCH (e:${ENTITY_LABEL} {entityId: entityId})-[:${SUBORDINATE_TO}]->(s)
  MATCH path = shortestPath((s)-[:${SUBORDINATE_TO}*1..]->(e))
  RETURN collect(DISTINCT entityId) AS inLoops
`

/** One Entity's superior, as set by an import. */
export interface SuperiorLink {
  entityId: string
  superiorId: string
}

export interface SetSuperiorsResult {
  counts: UpsertCounts
  /** Entities left in a loop of superiors. The caller must roll back if any. */
  entitiesInLoops: string[]
}

export type SetSuperiorResult =
  | { outcome: 'set'; chainOfCommand: Entity[] }
  | { outcome: 'entity-not-found' | 'superior-not-found' | 'would-create-loop' }

/**
 * Reads and writes Subordination: the SUBORDINATE_TO relationship from an
 * Entity to the one Entity directly above it. Every write takes the
 * structure lock first.
 */
@Injectable()
export class SubordinationRepository {
  constructor(private readonly neogmaService: NeogmaService) {}

  private get neogma() {
    return this.neogmaService.neogma
  }

  /**
   * Sets many superiors inside the caller's transaction, under the structure
   * lock, then reports any Entity the changes left in a loop. Each Entity
   * may appear only once in `links`.
   */
  async setSuperiors(links: SuperiorLink[], tx: Runnable): Promise<SetSuperiorsResult> {
    if (!links.length)
      return { counts: { created: 0, updated: 0, unchanged: 0 }, entitiesInLoops: [] }
    await this.run(TAKE_STRUCTURE_LOCK, {}, tx)
    const changed: string[] = []
    const counts = await runUpsertBatches(this.run.bind(this), SET_SUPERIORS, links, tx, (record) =>
      changed.push(...record.get('changed'))
    )
    if (!changed.length) return { counts, entitiesInLoops: [] }
    const loops = await this.run(LINKS_CLOSING_LOOPS, { entityIds: changed }, tx)
    return { counts, entitiesInLoops: loops.records[0].get('inLoops') }
  }

  /**
   * Sets or moves the Entity's superior, replacing any existing one, and
   * returns the resulting chain of command read in the same transaction.
   */
  async setSuperior(entityId: string, superiorId: string): Promise<SetSuperiorResult> {
    return retryOnWriteConflict(() =>
      this.neogma.getTransaction(null, async (tx): Promise<SetSuperiorResult> => {
        await this.run(TAKE_STRUCTURE_LOCK, {}, tx)
        const result = await this.run(SET_SUPERIOR, { entityId, superiorId }, tx)
        const outcome = result.records[0].get('outcome')
        if (outcome !== 'set') return { outcome }
        return { outcome, chainOfCommand: await this.chainOfCommand(entityId, tx) }
      })
    )
  }

  /** Makes the Entity top-level. Returns false if it doesn't exist. */
  async clearSuperior(entityId: string): Promise<boolean> {
    return retryOnWriteConflict(() =>
      this.neogma.getTransaction(null, async (tx) => {
        await this.run(TAKE_STRUCTURE_LOCK, {}, tx)
        return (await this.run(CLEAR_SUPERIOR, { entityId }, tx)).records.length > 0
      })
    )
  }

  /** The superiors above the Entity, nearest first, or null if it doesn't exist. */
  async chainOfCommand(entityId: string, tx?: Runnable): Promise<Entity[] | null> {
    const result = await this.run(CHAIN_OF_COMMAND, { entityId }, tx)
    return result.records.length ? result.records[0].get('chain') : null
  }

  /**
   * The Entities below this one, directly or at any depth, ordered by ID.
   * Each carries its superior's ID so a client can build the tree. Null if
   * the Entity doesn't exist.
   */
  async subordinates(entityId: string, scope: SubordinateScope): Promise<Subordinate[] | null> {
    const query = scope === 'all' ? ALL_SUBORDINATES : DIRECT_SUBORDINATES
    const result = await this.run(query, { entityId })
    if (!result.records.length) return null
    const subordinates: Subordinate[] = result.records[0].get('subordinates')
    return subordinates.sort((a, b) => compareSequentialIds(a.entityId, b.entityId))
  }

  private run(cypher: string, params: Record<string, unknown> = {}, tx?: Runnable) {
    return this.neogma.queryRunner.run(cypher, params, tx)
  }
}
