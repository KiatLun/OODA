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
export function assertIdentifiers(...values: string[]): void {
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

/**
 * A write found fewer nodes than it was checked against moments earlier,
 * because a concurrent transaction deleted some. Retried like other conflicts,
 * so the retry's checks report what is now missing.
 */
export class ConcurrentChangeError extends Error {}

/** True when a write failed because a uniqueness constraint was violated. */
export function isUniquenessViolation(error: unknown): boolean {
  return (
    error instanceof Neo4jError &&
    error.code === 'Neo.ClientError.Schema.ConstraintValidationFailed'
  )
}

/**
 * True when a write lost a race with another write: a uniqueness constraint
 * rejected it, a node it matched was deleted by a concurrent transaction
 * before it could use it, or Neo4j reported a transient error such as a deadlock.
 */
export function isWriteConflict(error: unknown): boolean {
  if (error instanceof ConcurrentChangeError) return true
  if (!(error instanceof Neo4jError)) return false
  return (
    isUniquenessViolation(error) ||
    error.code === 'Neo.ClientError.Statement.EntityNotFound' ||
    error.code.startsWith('Neo.TransientError.')
  )
}

/**
 * Runs a write, retrying when it lost a race with a concurrent write, e.g.
 * two creates picking the same next ID, two MERGEs creating the same
 * Capability Category, or a create linking to a category a delete just removed.
 */
export async function retryOnWriteConflict<T>(write: () => Promise<T>, attempts = 5): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await write()
    } catch (error) {
      if (attempt >= attempts || !isWriteConflict(error)) throw error
    }
  }
}
