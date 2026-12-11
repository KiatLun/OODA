import type { Runnable } from 'neogma'
import type { QueryResult } from 'neo4j-driver'

/** Rows per statement. All batches of one import still share its transaction. */
export const UPSERT_BATCH_SIZE = 1000

export interface UpsertCounts {
  created: number
  updated: number
  unchanged: number
}

type Run = (cypher: string, params: Record<string, unknown>, tx: Runnable) => Promise<QueryResult>

/**
 * Runs an `UNWIND $rows` upsert in batches inside the caller's transaction.
 * The Cypher must return one row with `created` and `updated` counts.
 */
export async function runUpsertBatches(
  run: Run,
  cypher: string,
  rows: object[],
  tx: Runnable
): Promise<UpsertCounts> {
  let created = 0
  let updated = 0
  for (let start = 0; start < rows.length; start += UPSERT_BATCH_SIZE) {
    const result = await run(cypher, { rows: rows.slice(start, start + UPSERT_BATCH_SIZE) }, tx)
    created += result.records[0].get('created').toNumber()
    updated += result.records[0].get('updated').toNumber()
  }
  return { created, updated, unchanged: rows.length - created - updated }
}
