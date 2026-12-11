/**
 * Uniqueness constraints the graph relies on. They match the manual ingestion
 * script, so a database seeded by hand and one created by the app agree.
 * Every statement is idempotent (IF NOT EXISTS).
 */
export const GRAPH_CONSTRAINTS: readonly string[] = [
  'CREATE CONSTRAINT entity_id_unique IF NOT EXISTS FOR (e:Entity) REQUIRE e.entityId IS UNIQUE',
  'CREATE CONSTRAINT capability_id_unique IF NOT EXISTS FOR (c:Capability) REQUIRE c.capabilityId IS UNIQUE',
  'CREATE CONSTRAINT capability_category_unique IF NOT EXISTS FOR (cc:CapabilityCategory) REQUIRE cc.name IS UNIQUE',
]
