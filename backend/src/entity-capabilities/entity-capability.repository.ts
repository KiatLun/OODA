import { Injectable } from '@nestjs/common'
import { NeogmaService } from '@neogma/nest'
import { compareSequentialIds, retryOnWriteConflict } from '../database/next-id'
import { Capability, CapabilityCategory } from '../capabilities/capability'
import {
  BELONGS_TO_CATEGORY,
  CAPABILITY_CATEGORY_LABEL,
  CAPABILITY_LABEL,
  HAS_CAPABILITY,
} from '../capabilities/capability.nodes'
import { ENTITY_LABEL } from '../entities/entity.node'

/** Finds both nodes and names what is missing, if anything. */
const FIND_BOTH = `
  OPTIONAL MATCH (e:${ENTITY_LABEL} {entityId: $entityId})
  OPTIONAL MATCH (c:${CAPABILITY_LABEL} {capabilityId: $capabilityId})
  WITH e, c,
       CASE
         WHEN e IS NULL THEN 'entity-not-found'
         WHEN c IS NULL THEN 'capability-not-found'
         ELSE 'ok'
       END AS outcome
`

/** MERGE makes adding a Capability the Entity already has a no-op. */
const ADD_CAPABILITY = `
  ${FIND_BOTH}
  CALL {
    WITH e, c, outcome
    WITH e, c, outcome WHERE outcome = 'ok'
    MERGE (e)-[:${HAS_CAPABILITY}]->(c)
  }
  CALL {
    WITH e
    OPTIONAL MATCH (e)-[:${HAS_CAPABILITY}]->(owned:${CAPABILITY_LABEL})
    OPTIONAL MATCH (owned)-[:${BELONGS_TO_CATEGORY}]->(cat:${CAPABILITY_CATEGORY_LABEL})
    RETURN collect(owned {.capabilityId, .name, category: cat.name}) AS capabilities
  }
  RETURN outcome, capabilities
`

/** Deletes only the link; the shared Capability node stays. */
const REMOVE_CAPABILITY = `
  ${FIND_BOTH}
  CALL {
    WITH e, c, outcome
    WITH e, c, outcome WHERE outcome = 'ok'
    OPTIONAL MATCH (e)-[link:${HAS_CAPABILITY}]->(c)
    DELETE link
  }
  RETURN outcome
`

const ENTITY_CAPABILITIES = `
  MATCH (e:${ENTITY_LABEL} {entityId: $entityId})
  OPTIONAL MATCH (e)-[:${HAS_CAPABILITY}]->(c:${CAPABILITY_LABEL})
  OPTIONAL MATCH (c)-[:${BELONGS_TO_CATEGORY}]->(cat:${CAPABILITY_CATEGORY_LABEL})
  WITH e, collect(c {.capabilityId, .name, category: cat.name}) AS capabilities
  RETURN capabilities
`

/**
 * An Entity's Capability Categories, always worked out from its Capabilities
 * at read time. Nothing links an Entity to a category directly.
 */
const ENTITY_CATEGORIES = `
  MATCH (e:${ENTITY_LABEL} {entityId: $entityId})
  OPTIONAL MATCH (e)-[:${HAS_CAPABILITY}]->(:${CAPABILITY_LABEL})
                 -[:${BELONGS_TO_CATEGORY}]->(cat:${CAPABILITY_CATEGORY_LABEL})
  WITH e, collect(DISTINCT cat.name) AS names
  RETURN names
`

export type LinkOutcome = 'ok' | 'entity-not-found' | 'capability-not-found'

export interface AddOutcome {
  outcome: LinkOutcome
  /** The Entity's Capabilities, read in the same statement as the write. */
  capabilities: Capability[]
}

function sortById(capabilities: Capability[]): Capability[] {
  return capabilities.sort((a, b) => compareSequentialIds(a.capabilityId, b.capabilityId))
}

/** Reads and writes HAS_CAPABILITY: which shared Capabilities an Entity has. */
@Injectable()
export class EntityCapabilityRepository {
  constructor(private readonly neogmaService: NeogmaService) {}

  private run(cypher: string, params: Record<string, unknown>) {
    return this.neogmaService.neogma.queryRunner.run(cypher, params)
  }

  async add(entityId: string, capabilityId: string): Promise<AddOutcome> {
    return retryOnWriteConflict(async () => {
      const result = await this.run(ADD_CAPABILITY, { entityId, capabilityId })
      const record = result.records[0]
      return { outcome: record.get('outcome'), capabilities: sortById(record.get('capabilities')) }
    })
  }

  async remove(entityId: string, capabilityId: string): Promise<LinkOutcome> {
    return retryOnWriteConflict(async () => {
      const result = await this.run(REMOVE_CAPABILITY, { entityId, capabilityId })
      return result.records[0].get('outcome')
    })
  }

  /** The Entity's Capabilities ordered by ID, or null if the Entity doesn't exist. */
  async capabilitiesOf(entityId: string): Promise<Capability[] | null> {
    const result = await this.run(ENTITY_CAPABILITIES, { entityId })
    if (!result.records.length) return null
    return sortById(result.records[0].get('capabilities'))
  }

  /** The Entity's Capability Categories by name, or null if the Entity doesn't exist. */
  async categoriesOf(entityId: string): Promise<CapabilityCategory[] | null> {
    const result = await this.run(ENTITY_CATEGORIES, { entityId })
    if (!result.records.length) return null
    const names: string[] = result.records[0].get('names')
    return names.sort((a, b) => a.localeCompare(b)).map((name) => ({ name }))
  }
}
