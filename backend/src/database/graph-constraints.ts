/**
 * Uniqueness constraints the graph relies on. The first three match the
 * manual ingestion script. The last makes Capability Category names unique
 * ignoring case. Every statement is idempotent (IF NOT EXISTS).
 */
export const GRAPH_CONSTRAINTS: readonly string[] = [
  'CREATE CONSTRAINT entity_id_unique IF NOT EXISTS FOR (e:Entity) REQUIRE e.entityId IS UNIQUE',
  'CREATE CONSTRAINT capability_id_unique IF NOT EXISTS FOR (c:Capability) REQUIRE c.capabilityId IS UNIQUE',
  'CREATE CONSTRAINT capability_category_unique IF NOT EXISTS FOR (cc:CapabilityCategory) REQUIRE cc.name IS UNIQUE',
  'CREATE CONSTRAINT capability_category_key_unique IF NOT EXISTS FOR (cc:CapabilityCategory) REQUIRE cc.nameKey IS UNIQUE',
]

/**
 * Gives categories created outside the API (e.g. by the manual ingestion
 * script) the case-insensitive `nameKey` the API matches categories by.
 */
export const BACKFILL_CATEGORY_KEYS =
  'MATCH (cc:CapabilityCategory) WHERE cc.nameKey IS NULL SET cc.nameKey = toLower(trim(cc.name))'
