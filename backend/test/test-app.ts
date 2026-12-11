import { INestApplication } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import { NeogmaService } from '@neogma/nest'
import { AppModule } from '../src/app.module'
import { setupApp } from '../src/setup-app'

/** Boots the full app against the test Neo4j started by the Jest global setup. */
export async function createTestApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile()
  const app = moduleRef.createNestApplication()
  setupApp(app)
  await app.init()
  return app
}

/** Runs raw Cypher against the test database, for arranging and asserting. */
export async function runCypher(app: INestApplication, cypher: string, params = {}) {
  return app.get(NeogmaService).neogma.queryRunner.run(cypher, params)
}

/** Deletes all nodes and relationships, keeping constraints. */
export async function clearGraph(app: INestApplication): Promise<void> {
  await runCypher(app, 'MATCH (n) DETACH DELETE n')
}
