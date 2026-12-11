import { Neo4jError } from 'neo4j-driver'

/**
 * Cypher that works out the next sequential ID for a prefix, e.g. ENT-001,
 * ENT-002, and binds it to `newId`. The next number is one more than the
 * highest existing ID of that shape, so IDs supplied by CSV imports are
 * respected. Numbers are zero-padded to at least three digits.
 */
export function nextIdCypher(label: string, idProperty: string, prefix: string): string {
  assertIdentifiers(label, idProperty, prefix)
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

const IDENTIFIER = /^[A-Za-z][A-Za-z0-9_]*$/

/**
 * The label, property and prefix are pasted into Cypher, so they must be
 * code constants, never user input. This guard makes misuse fail loudly.
 */
function assertIdentifiers(...values: string[]): void {
  for (const value of values) {
    if (!IDENTIFIER.test(value)) throw new Error(`Unsafe Cypher identifier: ${value}`)
  }
}

/**
 * Orders sequential IDs by their number, so ENT-999 comes before ENT-1000.
 * Assumes IDs share one prefix; shorter IDs (fewer digits) sort first.
 */
export function compareSequentialIds(a: string, b: string): number {
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0)
}

/** True when a write failed because a uniqueness constraint was violated. */
export function isUniquenessViolation(error: unknown): boolean {
  return (
    error instanceof Neo4jError &&
    error.code === 'Neo.ClientError.Schema.ConstraintValidationFailed'
  )
}

/**
 * Runs a write, retrying when a concurrent write got there first and a
 * uniqueness constraint rejected this one, e.g. two creates picking the same
 * next ID, or two MERGEs creating the same Capability Category.
 */
export async function retryOnUniquenessViolation<T>(
  write: () => Promise<T>,
  attempts = 5
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await write()
    } catch (error) {
      if (attempt >= attempts || !isUniquenessViolation(error)) throw error
    }
  }
}
