import { INestApplication } from '@nestjs/common'
import * as request from 'supertest'
import { clearGraph, createTestApp, runCypher } from './test-app'

describe('Entities (e2e)', () => {
  let app: INestApplication
  const api = () => request(app.getHttpServer())

  beforeAll(async () => {
    app = await createTestApp()
  })

  beforeEach(async () => {
    await clearGraph(app)
  })

  afterAll(async () => {
    await app.close()
  })

  describe('POST /api/entities', () => {
    it('creates an Entity with the next generated ID', async () => {
      const first = await api().post('/api/entities').send({ name: 'Army HQ' }).expect(201)
      const second = await api().post('/api/entities').send({ name: '1st Division' }).expect(201)
      expect(first.body).toEqual({ entityId: 'ENT-001', name: 'Army HQ' })
      expect(second.body).toEqual({ entityId: 'ENT-002', name: '1st Division' })
    })

    it('continues after the highest existing ID, including IDs from a CSV import', async () => {
      await runCypher(app, "CREATE (:Entity {entityId: 'ENT-010', name: 'Logistics Unit'})")
      await runCypher(app, "CREATE (:Entity {entityId: 'ENT-002', name: '1st Division'})")
      const res = await api().post('/api/entities').send({ name: 'New Unit' }).expect(201)
      expect(res.body.entityId).toBe('ENT-011')
    })

    it('keeps counting past ENT-999', async () => {
      await runCypher(app, "CREATE (:Entity {entityId: 'ENT-999', name: 'x'})")
      const res = await api().post('/api/entities').send({ name: 'y' }).expect(201)
      expect(res.body.entityId).toBe('ENT-1000')
    })

    it('gives concurrent creates different IDs', async () => {
      const responses = await Promise.all(
        Array.from({ length: 5 }, (_, i) =>
          api()
            .post('/api/entities')
            .send({ name: `E${i}` })
        )
      )
      const ids = responses.map((r) => r.body.entityId)
      expect(responses.every((r) => r.status === 201)).toBe(true)
      expect(new Set(ids).size).toBe(5)
    })

    it('trims the name', async () => {
      const res = await api().post('/api/entities').send({ name: '  Signals Unit  ' }).expect(201)
      expect(res.body.name).toBe('Signals Unit')
    })

    it.each([{}, { name: '' }, { name: '   ' }, { name: 42 }, { name: 'x'.repeat(201) }])(
      'rejects an invalid body %j',
      async (body) => {
        await api().post('/api/entities').send(body).expect(400)
      }
    )

    it('rejects a client-supplied entityId', async () => {
      await api().post('/api/entities').send({ name: 'x', entityId: 'ENT-500' }).expect(400)
    })
  })

  describe('GET /api/entities', () => {
    it('lists all Entities ordered by ID', async () => {
      await api().post('/api/entities').send({ name: 'Army HQ' })
      await api().post('/api/entities').send({ name: '1st Division' })
      const res = await api().get('/api/entities').expect(200)
      expect(res.body).toEqual([
        { entityId: 'ENT-001', name: 'Army HQ' },
        { entityId: 'ENT-002', name: '1st Division' },
      ])
    })

    it('orders IDs by number, so ENT-1000 comes after ENT-999', async () => {
      await runCypher(app, "CREATE (:Entity {entityId: 'ENT-1000', name: 'b'})")
      await runCypher(app, "CREATE (:Entity {entityId: 'ENT-999', name: 'a'})")
      const res = await api().get('/api/entities').expect(200)
      expect(res.body.map((e) => e.entityId)).toEqual(['ENT-999', 'ENT-1000'])
    })

    it('returns an empty list when there are none', async () => {
      await api().get('/api/entities').expect(200).expect([])
    })
  })

  describe('GET /api/entities/:entityId', () => {
    it('returns the Entity', async () => {
      await api().post('/api/entities').send({ name: 'Army HQ' })
      await api()
        .get('/api/entities/ENT-001')
        .expect(200)
        .expect({ entityId: 'ENT-001', name: 'Army HQ' })
    })

    it('returns 404 for an unknown ID', async () => {
      await api().get('/api/entities/ENT-404').expect(404)
    })
  })

  describe('PATCH /api/entities/:entityId', () => {
    it('renames only the name', async () => {
      await api().post('/api/entities').send({ name: 'Old name' })
      await api()
        .patch('/api/entities/ENT-001')
        .send({ name: 'New name' })
        .expect(200)
        .expect({ entityId: 'ENT-001', name: 'New name' })
      await api().get('/api/entities/ENT-001').expect({ entityId: 'ENT-001', name: 'New name' })
    })

    it('returns 404 for an unknown ID', async () => {
      await api().patch('/api/entities/ENT-404').send({ name: 'x' }).expect(404)
    })

    it('rejects an empty name', async () => {
      await api().post('/api/entities').send({ name: 'Old name' })
      await api().patch('/api/entities/ENT-001').send({ name: ' ' }).expect(400)
    })
  })

  describe('DELETE /api/entities/:entityId', () => {
    it('deletes the Entity and its relationships, leaving other nodes', async () => {
      await runCypher(
        app,
        `CREATE (b:Entity {entityId: 'ENT-004', name: '11th Brigade'})
         CREATE (d:Entity {entityId: 'ENT-002', name: '1st Division'})
         CREATE (bn:Entity {entityId: 'ENT-007', name: '111th Battalion'})
         CREATE (c:Capability {capabilityId: 'CAP-001', name: 'Radio'})
         CREATE (b)-[:SUBORDINATE_TO]->(d)
         CREATE (bn)-[:SUBORDINATE_TO]->(b)
         CREATE (b)-[:HAS_CAPABILITY]->(c)`
      )
      await api().delete('/api/entities/ENT-004').expect(204)
      await api().get('/api/entities/ENT-004').expect(404)
      const rels = await runCypher(app, 'MATCH ()-[r]->() RETURN count(r) AS n')
      expect(rels.records[0].get('n').toNumber()).toBe(0)
      const nodes = await runCypher(app, 'MATCH (n) RETURN count(n) AS n')
      expect(nodes.records[0].get('n').toNumber()).toBe(3)
    })

    it('returns 404 for an unknown ID', async () => {
      await api().delete('/api/entities/ENT-404').expect(404)
    })
  })

  it('lists the Entity endpoints in Swagger', async () => {
    const res = await api().get('/api/docs-json').expect(200)
    expect(Object.keys(res.body.paths)).toEqual(
      expect.arrayContaining(['/api/entities', '/api/entities/{entityId}'])
    )
  })
})
