import type { Runnable } from 'neogma'
import type { QueryResult } from 'neo4j-driver'
import { ConcurrentChangeError } from './next-id'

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
 * The Cypher must return one row with `created` and `updated` counts. If it
 * also returns `matched` (rows whose nodes were found), every row must have
 * matched; otherwise a node was deleted concurrently and the write is retried.
 */
export async function runUpsertBatches(
  run: Run,
  cypher: string,
  rows: object[],
  tx: Runnable,
  /** Called with each batch's result row, for extra values the Cypher returns. */
  onBatch?: (record: QueryResult['records'][number]) => void
): Promise<UpsertCounts> {
  let created = 0
  let updated = 0
  for (let start = 0; start < rows.length; start += UPSERT_BATCH_SIZE) {
    const batch = rows.slice(start, start + UPSERT_BATCH_SIZE)
    const result = await run(cypher, { rows: batch }, tx)
    const record = result.records[0]
    if (record.has('matched') && record.get('matched').toNumber() < batch.length) {
      throw new ConcurrentChangeError('A node referenced by the import was deleted while it ran')
    }
    onBatch?.(record)
    created += record.get('created').toNumber()
    updated += record.get('updated').toNumber()
  }
  return { created, updated, unchanged: rows.length - created - updated }
}
