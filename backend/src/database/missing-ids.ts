import type { Runnable } from 'neogma'
import type { QueryResult } from 'neo4j-driver'
import { assertIdentifiers } from './next-id'

type Run = (cypher: string, params: Record<string, unknown>, tx?: Runnable) => Promise<QueryResult>

/**
 * Cypher returning, as `missing`, which of `$ids` have no node with that
 * label and ID property. Label and property must be code constants.
 */
export function missingIdsCypher(label: string, idProperty: string): string {
  assertIdentifiers(label, idProperty)
  return `
    UNWIND $ids AS id
    OPTIONAL MATCH (n:${label} {${idProperty}: id})
    WITH id WHERE n IS NULL
    RETURN collect(id) AS missing
  `
}

/** Runs a missingIdsCypher query; `tx` is optional for a read outside any transaction. */
export async function findMissingIds(
  run: Run,
  cypher: string,
  ids: string[],
  tx?: Runnable
): Promise<string[]> {
  if (!ids.length) return []
  const result = await run(cypher, { ids }, tx)
  return result.records[0].get('missing')
}
