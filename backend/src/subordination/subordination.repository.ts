import { Injectable } from '@nestjs/common'
import { NeogmaService } from '@neogma/nest'
import type { Runnable } from 'neogma'
import { compareSequentialIds, retryOnWriteConflict } from '../database/next-id'
import { Entity } from '../entities/entity'
import { ENTITY_LABEL } from '../entities/entity.node'
import { Subordinate } from './subordinate'

export const SUBORDINATE_TO = 'SUBORDINATE_TO'

/**
 * Every change to the organisational structure first takes this lock, so
 * changes run one at a time. Without it, two moves at the same moment could
 * each pass the loop check and together create a loop. CSV imports that
 * write SUBORDINATE_TO must take the same lock.
 */
const TAKE_STRUCTURE_LOCK = `
  MERGE (lock:_Lock {name: 'organisational-structure'})
  SET lock.version = coalesce(lock.version, 0) + 1
`

const ENTITY_EXISTS = `
  MATCH (e:${ENTITY_LABEL} {entityId: $entityId})
  RETURN e.entityId AS entityId
`

/** True when the superior is the Entity itself or already somewhere below it. */
const WOULD_CREATE_LOOP = `
  MATCH (e:${ENTITY_LABEL} {entityId: $entityId}), (s:${ENTITY_LABEL} {entityId: $superiorId})
  RETURN e = s OR EXISTS { (s)-[:${SUBORDINATE_TO}*1..]->(e) } AS loop
`

const REMOVE_SUPERIOR = `
  MATCH (e:${ENTITY_LABEL} {entityId: $entityId})-[r:${SUBORDINATE_TO}]->()
  DELETE r
`

const ADD_SUPERIOR = `
  MATCH (e:${ENTITY_LABEL} {entityId: $entityId}), (s:${ENTITY_LABEL} {entityId: $superiorId})
  CREATE (e)-[:${SUBORDINATE_TO}]->(s)
`

/**
 * The superiors above the Entity, nearest first. If hand-loaded data gives an
 * Entity more than one superior, the longest chain is returned.
 */
const CHAIN_OF_COMMAND = `
  MATCH (e:${ENTITY_LABEL} {entityId: $entityId})
  OPTIONAL MATCH path = (e)-[:${SUBORDINATE_TO}*1..]->(top:${ENTITY_LABEL})
  WHERE NOT (top)-[:${SUBORDINATE_TO}]->()
  WITH e, path ORDER BY length(path) DESC LIMIT 1
  RETURN [n IN coalesce(nodes(path)[1..], []) | n {.entityId, .name}] AS chain
`

const DIRECT_SUBORDINATES = `
  MATCH (e:${ENTITY_LABEL} {entityId: $entityId})
  OPTIONAL MATCH (sub:${ENTITY_LABEL})-[:${SUBORDINATE_TO}]->(e)
  RETURN e.entityId AS found,
         collect(sub {.entityId, .name, superiorId: e.entityId}) AS subordinates
`

const ALL_SUBORDINATES = `
  MATCH (e:${ENTITY_LABEL} {entityId: $entityId})
  OPTIONAL MATCH (sub:${ENTITY_LABEL})-[:${SUBORDINATE_TO}*1..]->(e)
  WITH e, collect(DISTINCT sub) AS subs
  RETURN e.entityId AS found,
         [sub IN subs | sub {
           .entityId, .name,
           superiorId: head([(sub)-[:${SUBORDINATE_TO}]->(boss) | boss.entityId])
         }] AS subordinates
`

export type SetSuperiorResult =
  | { outcome: 'set' }
  | { outcome: 'entity-not-found' }
  | { outcome: 'superior-not-found' }
  | { outcome: 'would-create-loop' }

/**
 * Reads and writes Subordination: the SUBORDINATE_TO relationship from an
 * Entity to the one Entity directly above it.
 */
@Injectable()
export class SubordinationRepository {
  constructor(private readonly neogmaService: NeogmaService) {}

  private get neogma() {
    return this.neogmaService.neogma
  }

  /** Sets or moves the Entity's superior, replacing any existing one. */
  async setSuperior(entityId: string, superiorId: string): Promise<SetSuperiorResult> {
    return retryOnWriteConflict(() =>
      this.neogma.getTransaction(null, async (tx): Promise<SetSuperiorResult> => {
        await this.run(TAKE_STRUCTURE_LOCK, {}, tx)
        if (!(await this.exists(entityId, tx))) return { outcome: 'entity-not-found' }
        if (!(await this.exists(superiorId, tx))) return { outcome: 'superior-not-found' }
        const loop = await this.run(WOULD_CREATE_LOOP, { entityId, superiorId }, tx)
        if (loop.records[0].get('loop')) return { outcome: 'would-create-loop' }
        await this.run(REMOVE_SUPERIOR, { entityId }, tx)
        await this.run(ADD_SUPERIOR, { entityId, superiorId }, tx)
        return { outcome: 'set' }
      })
    )
  }

  /** Makes the Entity top-level. Returns false if it doesn't exist. */
  async clearSuperior(entityId: string): Promise<boolean> {
    return retryOnWriteConflict(() =>
      this.neogma.getTransaction(null, async (tx) => {
        await this.run(TAKE_STRUCTURE_LOCK, {}, tx)
        if (!(await this.exists(entityId, tx))) return false
        await this.run(REMOVE_SUPERIOR, { entityId }, tx)
        return true
      })
    )
  }

  /** The superiors above the Entity, nearest first, or null if it doesn't exist. */
  async chainOfCommand(entityId: string): Promise<Entity[] | null> {
    const result = await this.run(CHAIN_OF_COMMAND, { entityId })
    return result.records.length ? result.records[0].get('chain') : null
  }

  /**
   * The Entities below this one: only those directly below, or every
   * descendant. Each carries its own superior's ID so a client can build the
   * tree. Null if the Entity doesn't exist.
   */
  async subordinates(entityId: string, scope: 'direct' | 'all'): Promise<Subordinate[] | null> {
    const query = scope === 'all' ? ALL_SUBORDINATES : DIRECT_SUBORDINATES
    const result = await this.run(query, { entityId })
    if (!result.records.length) return null
    const subordinates: Subordinate[] = result.records[0].get('subordinates')
    return subordinates.sort((a, b) => compareSequentialIds(a.entityId, b.entityId))
  }

  private async exists(entityId: string, tx: Runnable): Promise<boolean> {
    return (await this.run(ENTITY_EXISTS, { entityId }, tx)).records.length > 0
  }

  private run(cypher: string, params: Record<string, unknown> = {}, tx?: Runnable) {
    return this.neogma.queryRunner.run(cypher, params, tx)
  }
}
