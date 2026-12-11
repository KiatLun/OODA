/**
 * Every change to the organisational structure (SUBORDINATE_TO) takes this
 * lock first, in the same transaction, so changes run one at a time. Without
 * it, two moves at the same moment could each pass the loop check and
 * together create a loop. The lock is a `_Lock` node, which is not part of
 * the domain: graph-wide reads should ignore that label.
 */
export const TAKE_STRUCTURE_LOCK = `
  MERGE (lock:_Lock {name: 'organisational-structure'})
  SET lock.version = coalesce(lock.version, 0) + 1
`
