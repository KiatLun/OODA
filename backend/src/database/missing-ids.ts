import { assertIdentifiers } from './next-id'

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
