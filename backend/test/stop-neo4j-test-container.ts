import { StartedNeo4jContainer } from '@testcontainers/neo4j'

export default async function stopNeo4j(): Promise<void> {
  const container = (globalThis as { __NEO4J_CONTAINER__?: StartedNeo4jContainer })
    .__NEO4J_CONTAINER__
  await container?.stop()
}
