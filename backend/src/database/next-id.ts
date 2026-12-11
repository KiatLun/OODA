import { Neo4jError } from 'neo4j-driver'

/**
 * Cypher that works out the next sequential ID for a prefix, e.g. ENT-001,
 * ENT-002, and binds it to `newId`. The next number is one more than the
 * highest existing ID of that shape, so IDs supplied by CSV imports are
 * respected. Numbers are zero-padded to at least three digits.
 */
export function nextIdCypher(label: string, idProperty: string, prefix: string): string {
  return `
    OPTIONAL MATCH (existing:${label})
    WHERE existing.${idProperty} =~ '${prefix}-[0-9]+'
    WITH coalesce(max(toInteger(substring(existing.${idProperty}, ${prefix.length + 1}))), 0) + 1 AS next
    WITH '${prefix}-' + CASE WHEN size(toString(next)) < 3
                             THEN right('000' + toString(next), 3)
                             ELSE toString(next) END AS newId
  `
}

/**
 * Cypher that creates a node with the next sequential ID (see nextIdCypher).
 * Expects `$props` (other properties to set) and returns the node as `n`.
 */
export function createWithNextIdCypher(label: string, idProperty: string, prefix: string): string {
  return `
    ${nextIdCypher(label, idProperty, prefix)}
    CREATE (n:${label} {${idProperty}: newId})
    SET n += $props
    RETURN n
  `
}

/** True when a write failed because a uniqueness constraint was violated. */
export function isUniquenessViolation(error: unknown): boolean {
  return (
    error instanceof Neo4jError &&
    error.code === 'Neo.ClientError.Schema.ConstraintValidationFailed'
  )
}

/**
 * Runs a create-with-next-ID write, retrying when a concurrent create took the
 * same ID first (the uniqueness constraint rejects the second one).
 */
export async function withIdRetry<T>(create: () => Promise<T>, attempts = 5): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await create()
    } catch (error) {
      if (attempt >= attempts || !isUniquenessViolation(error)) throw error
    }
  }
}
