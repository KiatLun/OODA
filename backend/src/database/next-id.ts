import { Neo4jError } from 'neo4j-driver'

/**
 * Builds the Cypher that creates a node with the next sequential ID for a
 * prefix, e.g. ENT-001, ENT-002. The next number is one more than the highest
 * existing ID of that shape, so IDs supplied by CSV imports are respected.
 * Numbers are zero-padded to at least three digits.
 *
 * The query expects `$props` (other properties to set) and returns the node as `n`.
 */
export function createWithNextIdCypher(label: string, idProperty: string, prefix: string): string {
  assertIdentifiers(label, idProperty, prefix)
  return `
    OPTIONAL MATCH (existing:${label})
    WHERE existing.${idProperty} =~ '${prefix}-[0-9]+'
    WITH coalesce(max(toInteger(substring(existing.${idProperty}, ${prefix.length + 1}))), 0) + 1 AS next
    WITH CASE WHEN size(toString(next)) < 3
              THEN right('000' + toString(next), 3)
              ELSE toString(next) END AS digits
    CREATE (n:${label} {${idProperty}: '${prefix}-' + digits})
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
  create: () => Promise<T>,
  attempts = 5
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await create()
    } catch (error) {
      if (attempt >= attempts || !isUniquenessViolation(error)) throw error
    }
  }
}
