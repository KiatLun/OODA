import { Inject, Injectable } from '@nestjs/common'
import { getModelToken, ModelOf, NeogmaService } from '@neogma/nest'
import { nextIdCypher, withIdRetry } from '../database/next-id'
import { Capability, CapabilityCategory } from './capability'
import {
  BELONGS_TO_CATEGORY,
  CAPABILITY_CATEGORY_LABEL,
  CAPABILITY_ID_PREFIX,
  CAPABILITY_LABEL,
  CapabilityCategoryNode,
} from './capability.nodes'

type CategoryModel = ModelOf<typeof CapabilityCategoryNode>

const RETURN_CAPABILITY = `
  OPTIONAL MATCH (c)-[:${BELONGS_TO_CATEGORY}]->(cat:${CAPABILITY_CATEGORY_LABEL})
  RETURN c.capabilityId AS capabilityId, c.name AS name, cat.name AS category
`

const CREATE_CAPABILITY = `
  ${nextIdCypher(CAPABILITY_LABEL, 'capabilityId', CAPABILITY_ID_PREFIX)}
  MERGE (cat:${CAPABILITY_CATEGORY_LABEL} {name: $category})
  CREATE (c:${CAPABILITY_LABEL} {capabilityId: newId, name: $name})
  CREATE (c)-[:${BELONGS_TO_CATEGORY}]->(cat)
  WITH c
  ${RETURN_CAPABILITY}
`

const FIND_CAPABILITIES = `
  MATCH (c:${CAPABILITY_LABEL})
  WHERE $capabilityId IS NULL OR c.capabilityId = $capabilityId
  WITH c ORDER BY c.capabilityId
  ${RETURN_CAPABILITY}
`

const RENAME_CAPABILITY = `
  MATCH (c:${CAPABILITY_LABEL} {capabilityId: $capabilityId})
  SET c.name = $name
  RETURN c.capabilityId AS capabilityId
`

/** Replaces the Capability's category link, so it always has exactly one. */
const MOVE_TO_CATEGORY = `
  MATCH (c:${CAPABILITY_LABEL} {capabilityId: $capabilityId})
  OPTIONAL MATCH (c)-[old:${BELONGS_TO_CATEGORY}]->()
  DELETE old
  WITH DISTINCT c
  MERGE (cat:${CAPABILITY_CATEGORY_LABEL} {name: $category})
  CREATE (c)-[:${BELONGS_TO_CATEGORY}]->(cat)
  RETURN c.capabilityId AS capabilityId
`

const DELETE_CAPABILITY = `
  MATCH (c:${CAPABILITY_LABEL} {capabilityId: $capabilityId})
  DETACH DELETE c
  RETURN count(*) AS deleted
`

export interface CapabilityChanges {
  name?: string
  category?: string
}

/**
 * Reads and writes Capabilities and Capability Categories. The only place
 * that knows how they are stored. A category is only ever a node linked by
 * BELONGS_TO_CATEGORY, never a property on the Capability.
 */
@Injectable()
export class CapabilityRepository {
  constructor(
    @Inject(getModelToken(CapabilityCategoryNode)) private readonly categories: CategoryModel,
    private readonly neogmaService: NeogmaService
  ) {}

  private get queryRunner() {
    return this.neogmaService.neogma.queryRunner
  }

  async create(name: string, category: string): Promise<Capability> {
    return withIdRetry(async () => {
      const result = await this.queryRunner.run(CREATE_CAPABILITY, { name, category })
      return toCapability(result.records[0])
    })
  }

  async findById(capabilityId: string): Promise<Capability | null> {
    const result = await this.queryRunner.run(FIND_CAPABILITIES, { capabilityId })
    return result.records.length ? toCapability(result.records[0]) : null
  }

  async findAll(): Promise<Capability[]> {
    const result = await this.queryRunner.run(FIND_CAPABILITIES, { capabilityId: null })
    return result.records.map(toCapability)
  }

  /** Applies the changes in one transaction. Returns null if the Capability doesn't exist. */
  async update(capabilityId: string, changes: CapabilityChanges): Promise<Capability | null> {
    const found = await withIdRetry(() =>
      this.neogmaService.neogma.getTransaction(null, async (tx) => {
        let exists = true
        if (changes.name !== undefined) {
          const renamed = await this.queryRunner.run(
            RENAME_CAPABILITY,
            { capabilityId, name: changes.name },
            tx
          )
          exists = renamed.records.length > 0
        }
        if (exists && changes.category !== undefined) {
          const moved = await this.queryRunner.run(
            MOVE_TO_CATEGORY,
            { capabilityId, category: changes.category },
            tx
          )
          exists = moved.records.length > 0
        }
        return exists
      })
    )
    return found ? this.findById(capabilityId) : null
  }

  /** Deletes the Capability and all its relationships. Returns false if it didn't exist. */
  async delete(capabilityId: string): Promise<boolean> {
    const result = await this.queryRunner.run(DELETE_CAPABILITY, { capabilityId })
    return result.records[0].get('deleted').toNumber() > 0
  }

  async findAllCategories(): Promise<CapabilityCategory[]> {
    const found = await this.categories.findMany({ order: [['name', 'ASC']], plain: true })
    return found.map((c) => ({ name: c.name }))
  }
}

function toCapability(record: { get(key: string): string }): Capability {
  return {
    capabilityId: record.get('capabilityId'),
    name: record.get('name'),
    category: record.get('category'),
  }
}
