import { Inject, Injectable } from '@nestjs/common'
import { getModelToken, ModelOf, NeogmaService } from '@neogma/nest'
import type { Runnable } from 'neogma'
import { compareSequentialIds, nextIdCypher, retryOnWriteConflict } from '../database/next-id'
import { Capability, CapabilityCategory } from './capability'
import { categoryKey, displayCategoryName } from './category-name'
import {
  BELONGS_TO_CATEGORY,
  CAPABILITY_CATEGORY_LABEL,
  CAPABILITY_ID_PREFIX,
  CAPABILITY_LABEL,
  CapabilityCategoryNode,
  CapabilityNode,
} from './capability.nodes'

type CapabilityModel = ModelOf<typeof CapabilityNode>
type CategoryModel = ModelOf<typeof CapabilityCategoryNode>

/** Projects `c` (a Capability) with the name of its category. */
const RETURN_CAPABILITY = `
  OPTIONAL MATCH (c)-[:${BELONGS_TO_CATEGORY}]->(cat:${CAPABILITY_CATEGORY_LABEL})
  RETURN c.capabilityId AS capabilityId, c.name AS name, cat.name AS category
`

/**
 * Finds the category by its case-insensitive key, or creates it with the
 * given spelling. An existing category keeps the spelling it was created with.
 * A category loaded outside the API without a key (e.g. by the manual
 * ingestion script while the app is running) is given one first.
 */
const MERGE_CATEGORY = `
  CALL {
    OPTIONAL MATCH (legacy:${CAPABILITY_CATEGORY_LABEL})
    WHERE legacy.nameKey IS NULL AND toLower(trim(legacy.name)) = $categoryKey
    SET legacy.nameKey = $categoryKey
    RETURN count(legacy) AS adopted
  }
  MERGE (cat:${CAPABILITY_CATEGORY_LABEL} {nameKey: $categoryKey})
  ON CREATE SET cat.name = $category
`

const CREATE_CAPABILITY = `
  ${nextIdCypher(CAPABILITY_LABEL, 'capabilityId', CAPABILITY_ID_PREFIX)}
  ${MERGE_CATEGORY}
  CREATE (c:${CAPABILITY_LABEL} {capabilityId: newId, name: $name})
  CREATE (c)-[:${BELONGS_TO_CATEGORY}]->(cat)
  WITH c
  ${RETURN_CAPABILITY}
`

const FIND_CAPABILITY = `
  MATCH (c:${CAPABILITY_LABEL} {capabilityId: $capabilityId})
  ${RETURN_CAPABILITY}
`

const FIND_ALL_CAPABILITIES = `
  MATCH (c:${CAPABILITY_LABEL})
  ${RETURN_CAPABILITY}
`

/** Replaces the Capability's category link, so it always has exactly one. */
const MOVE_TO_CATEGORY = `
  MATCH (c:${CAPABILITY_LABEL} {capabilityId: $capabilityId})
  OPTIONAL MATCH (c)-[old:${BELONGS_TO_CATEGORY}]->()
  DELETE old
  WITH DISTINCT c
  ${MERGE_CATEGORY}
  CREATE (c)-[:${BELONGS_TO_CATEGORY}]->(cat)
`

/** A category exists only while at least one Capability belongs to it. */
export const DELETE_EMPTY_CATEGORIES = `
  MATCH (cat:${CAPABILITY_CATEGORY_LABEL})
  WHERE NOT (cat)<-[:${BELONGS_TO_CATEGORY}]-()
  DELETE cat
`

export interface NewCapability {
  name: string
  category: string
}

export type CapabilityChanges = Partial<NewCapability>

/**
 * Reads and writes Capabilities and Capability Categories. The only place
 * that knows how they are stored. A category is only ever a node linked by
 * BELONGS_TO_CATEGORY, never a property on the Capability, and is deleted
 * once no Capability belongs to it. Plain node
 * changes use the Neogma models; anything spanning the category link uses Cypher.
 */
@Injectable()
export class CapabilityRepository {
  constructor(
    @Inject(getModelToken(CapabilityNode)) private readonly capabilityModel: CapabilityModel,
    @Inject(getModelToken(CapabilityCategoryNode)) private readonly categoryModel: CategoryModel,
    private readonly neogmaService: NeogmaService
  ) {}

  private get neogma() {
    return this.neogmaService.neogma
  }

  async create(capability: NewCapability): Promise<Capability> {
    return retryOnWriteConflict(async () => {
      const result = await this.neogma.queryRunner.run(CREATE_CAPABILITY, {
        name: capability.name,
        ...categoryParams(capability.category),
      })
      return toCapability(result.records[0])
    })
  }

  async findById(capabilityId: string, tx?: Runnable): Promise<Capability | null> {
    const result = await this.neogma.queryRunner.run(FIND_CAPABILITY, { capabilityId }, tx)
    return result.records.length ? toCapability(result.records[0]) : null
  }

  async findAll(): Promise<Capability[]> {
    const result = await this.neogma.queryRunner.run(FIND_ALL_CAPABILITIES)
    return result.records
      .map(toCapability)
      .sort((a, b) => compareSequentialIds(a.capabilityId, b.capabilityId))
  }

  /**
   * Renames and/or moves the Capability in one transaction and returns it as
   * it is after the change, or null if it doesn't exist.
   */
  async update(capabilityId: string, changes: CapabilityChanges): Promise<Capability | null> {
    return retryOnWriteConflict(() =>
      this.neogma.getTransaction(null, async (tx) => {
        if (!(await this.findById(capabilityId, tx))) return null
        if (changes.name !== undefined) {
          await this.capabilityModel.update(
            { name: changes.name },
            { where: { capabilityId }, session: tx }
          )
        }
        if (changes.category !== undefined) {
          await this.neogma.queryRunner.run(
            MOVE_TO_CATEGORY,
            { capabilityId, ...categoryParams(changes.category) },
            tx
          )
          await this.neogma.queryRunner.run(DELETE_EMPTY_CATEGORIES, {}, tx)
        }
        return this.findById(capabilityId, tx)
      })
    )
  }

  /**
   * Deletes the Capability and all its relationships, and its category if no
   * other Capability belongs to it. Returns false if it didn't exist.
   */
  async delete(capabilityId: string): Promise<boolean> {
    return retryOnWriteConflict(() =>
      this.neogma.getTransaction(null, async (tx) => {
        const deleted = await this.capabilityModel.delete({
          where: { capabilityId },
          detach: true,
          session: tx,
        })
        if (deleted > 0) await this.neogma.queryRunner.run(DELETE_EMPTY_CATEGORIES, {}, tx)
        return deleted > 0
      })
    )
  }

  async findAllCategories(): Promise<CapabilityCategory[]> {
    const found = await this.categoryModel.findMany({ order: [['name', 'ASC']], plain: true })
    return found.map((c) => ({ name: c.name }))
  }
}

function categoryParams(category: string) {
  return { category: displayCategoryName(category), categoryKey: categoryKey(category) }
}

interface CapabilityRecord {
  get(key: 'capabilityId' | 'name' | 'category'): string
}

function toCapability(record: CapabilityRecord): Capability {
  return {
    capabilityId: record.get('capabilityId'),
    name: record.get('name'),
    category: record.get('category'),
  }
}
