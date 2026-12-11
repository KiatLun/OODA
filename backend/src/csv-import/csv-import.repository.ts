import { Injectable } from '@nestjs/common'
import { NeogmaService } from '@neogma/nest'
import type { Runnable } from 'neogma'
import { DELETE_EMPTY_CATEGORIES } from '../capabilities/capability.repository'
import {
  BELONGS_TO_CATEGORY,
  CAPABILITY_CATEGORY_LABEL,
  CAPABILITY_LABEL,
} from '../capabilities/capability.nodes'
import { categoryKey } from '../capabilities/category-name'
import { retryOnWriteConflict } from '../database/next-id'
import { ENTITY_LABEL } from '../entities/entity.node'
import { CapabilityRow, EntityRow } from './validate-rows'

/** Rows per statement. All batches of one upload still share one transaction. */
const BATCH_SIZE = 1000

/** Adds or renames Entities by ID. Returns how many were created and renamed. */
const UPSERT_ENTITIES = `
  UNWIND $rows AS row
  OPTIONAL MATCH (existing:${ENTITY_LABEL} {entityId: row.entityId})
  WITH row, existing IS NULL AS isNew, existing.name AS oldName
  MERGE (e:${ENTITY_LABEL} {entityId: row.entityId})
  SET e.name = row.name
  RETURN sum(CASE WHEN isNew THEN 1 ELSE 0 END) AS created,
         sum(CASE WHEN NOT isNew AND coalesce(oldName, "") <> row.name THEN 1 ELSE 0 END) AS updated
`

/**
 * Gives a key to categories loaded without one (e.g. by the manual ingestion
 * script while the app is running), so the MERGE below finds them.
 */
const ADOPT_KEYLESS_CATEGORIES = `
  MATCH (legacy:${CAPABILITY_CATEGORY_LABEL})
  WHERE legacy.nameKey IS NULL AND toLower(trim(legacy.name)) IN $keys
  SET legacy.nameKey = toLower(trim(legacy.name))
`

/**
 * Adds or updates Capabilities by ID. Each one's category is found by its
 * case-insensitive key or created with the file's spelling, and replaces any
 * other category the Capability belonged to.
 */
const UPSERT_CAPABILITIES = `
  UNWIND $rows AS row
  OPTIONAL MATCH (existing:${CAPABILITY_LABEL} {capabilityId: row.capabilityId})
  OPTIONAL MATCH (existing)-[:${BELONGS_TO_CATEGORY}]->(oldCategory:${CAPABILITY_CATEGORY_LABEL})
  WITH row, existing IS NULL AS isNew, existing.name AS oldName,
       collect(oldCategory.nameKey) AS oldKeys
  MERGE (cat:${CAPABILITY_CATEGORY_LABEL} {nameKey: row.categoryKey})
  ON CREATE SET cat.name = row.category
  MERGE (c:${CAPABILITY_LABEL} {capabilityId: row.capabilityId})
  SET c.name = row.name
  WITH row, isNew, oldName, oldKeys, c, cat
  CALL (c, cat) {
    OPTIONAL MATCH (c)-[old:${BELONGS_TO_CATEGORY}]->(other)
    WHERE other <> cat
    DELETE old
  }
  MERGE (c)-[:${BELONGS_TO_CATEGORY}]->(cat)
  RETURN sum(CASE WHEN isNew THEN 1 ELSE 0 END) AS created,
         sum(CASE WHEN NOT isNew AND (coalesce(oldName, "") <> row.name OR oldKeys <> [row.categoryKey])
                  THEN 1 ELSE 0 END) AS updated
`

export interface ImportCounts {
  created: number
  updated: number
  unchanged: number
}

export interface ImportRows {
  entities?: EntityRow[]
  capabilities?: CapabilityRow[]
}

export interface ImportSummary {
  entities?: ImportCounts
  capabilities?: ImportCounts
}

/** Writes a validated CSV upload in one transaction: all of it, or none of it. */
@Injectable()
export class CsvImportRepository {
  constructor(private readonly neogmaService: NeogmaService) {}

  async import(rows: ImportRows): Promise<ImportSummary> {
    return retryOnWriteConflict(() =>
      this.neogmaService.neogma.getTransaction(null, async (tx) => {
        const summary: ImportSummary = {}
        if (rows.entities) summary.entities = await this.upsertEntities(rows.entities, tx)
        if (rows.capabilities) {
          summary.capabilities = await this.upsertCapabilities(rows.capabilities, tx)
        }
        return summary
      })
    )
  }

  private upsertEntities(rows: EntityRow[], tx: Runnable): Promise<ImportCounts> {
    return this.runInBatches(UPSERT_ENTITIES, rows, tx)
  }

  private async upsertCapabilities(rows: CapabilityRow[], tx: Runnable): Promise<ImportCounts> {
    const keyed = rows.map((row) => ({ ...row, categoryKey: categoryKey(row.category) }))
    const keys = [...new Set(keyed.map((row) => row.categoryKey))]
    await this.run(ADOPT_KEYLESS_CATEGORIES, { keys }, tx)
    const counts = await this.runInBatches(UPSERT_CAPABILITIES, keyed, tx)
    await this.run(DELETE_EMPTY_CATEGORIES, {}, tx)
    return counts
  }

  private async runInBatches(cypher: string, rows: object[], tx: Runnable): Promise<ImportCounts> {
    let created = 0
    let updated = 0
    for (let start = 0; start < rows.length; start += BATCH_SIZE) {
      const result = await this.run(cypher, { rows: rows.slice(start, start + BATCH_SIZE) }, tx)
      created += result.records[0].get('created').toNumber()
      updated += result.records[0].get('updated').toNumber()
    }
    return { created, updated, unchanged: rows.length - created - updated }
  }

  private run(cypher: string, params: Record<string, unknown>, tx: Runnable) {
    return this.neogmaService.neogma.queryRunner.run(cypher, params, tx)
  }
}
