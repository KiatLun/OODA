import { INestApplication } from '@nestjs/common'
import * as request from 'supertest'
import { GRAPH_CONSTRAINTS } from '../src/database/graph-constraints'
import { GraphSchemaService } from '../src/database/graph-schema.service'
import { createTestApp, runCypher } from './test-app'

describe('Neo4j foundation (e2e)', () => {
  let app: INestApplication

  beforeAll(async () => {
    app = await createTestApp()
  })

  afterAll(async () => {
    await app.close()
  })

  it('GET /api/health reports Neo4j as up', async () => {
    await request(app.getHttpServer())
      .get('/api/health')
      .expect(200)
      .expect({ status: 'ok', neo4j: 'up' })
  })

  it('creates the uniqueness constraints on startup', async () => {
    const result = await runCypher(app, 'SHOW CONSTRAINTS YIELD name RETURN name')
    const names = result.records.map((r) => r.get('name'))
    expect(names).toEqual(
      expect.arrayContaining([
        'entity_id_unique',
        'capability_id_unique',
        'capability_category_unique',
      ])
    )
    expect(GRAPH_CONSTRAINTS).toHaveLength(3)
  })

  it('applying the constraints again does not fail', async () => {
    await expect(app.get(GraphSchemaService).onModuleInit()).resolves.toBeUndefined()
  })

  it('rejects a second Entity with the same entityId', async () => {
    await runCypher(app, 'MATCH (e:Entity {entityId: $id}) DETACH DELETE e', { id: 'ENT-TEST' })
    await runCypher(app, 'CREATE (:Entity {entityId: $id})', { id: 'ENT-TEST' })
    await expect(
      runCypher(app, 'CREATE (:Entity {entityId: $id})', { id: 'ENT-TEST' })
    ).rejects.toThrow()
    await runCypher(app, 'MATCH (e:Entity {entityId: $id}) DETACH DELETE e', { id: 'ENT-TEST' })
  })

  it('serves the Swagger docs listing the health endpoint', async () => {
    const res = await request(app.getHttpServer()).get('/api/docs-json').expect(200)
    expect(Object.keys(res.body.paths)).toContain('/api/health')
  })
})
