import { Neo4jContainer } from '@testcontainers/neo4j'

/**
 * Jest global setup for integration tests. Starts a throwaway Neo4j matching
 * the version in docker-compose, unless NEO4J_TEST_URL points at one already
 * running (then NEO4J_TEST_USERNAME / NEO4J_TEST_PASSWORD are used).
 */
export const NEO4J_TEST_IMAGE = 'neo4j:5.26.35-community'

export default async function startNeo4j(): Promise<void> {
  if (process.env.NEO4J_TEST_URL) {
    process.env.NEO4J_URL = process.env.NEO4J_TEST_URL
    process.env.NEO4J_USERNAME = process.env.NEO4J_TEST_USERNAME ?? 'neo4j'
    process.env.NEO4J_PASSWORD = process.env.NEO4J_TEST_PASSWORD ?? 'password'
    return
  }
  const container = await new Neo4jContainer(NEO4J_TEST_IMAGE).withPassword('testpassword').start()
  process.env.NEO4J_URL = container.getBoltUri()
  process.env.NEO4J_USERNAME = container.getUsername()
  process.env.NEO4J_PASSWORD = container.getPassword()
  ;(globalThis as { __NEO4J_CONTAINER__?: unknown }).__NEO4J_CONTAINER__ = container
}
