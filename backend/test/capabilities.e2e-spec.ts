import { INestApplication } from '@nestjs/common'
import * as request from 'supertest'
import { clearGraph, createTestApp, runCypher } from './test-app'

describe('Capabilities (e2e)', () => {
  let app: INestApplication
  const api = () => request(app.getHttpServer())
  const create = (name: string, category: string) =>
    api().post('/api/capabilities').send({ name, category })
  const count = async (cypher: string) =>
    (await runCypher(app, cypher)).records[0].get('n').toNumber()

  beforeAll(async () => {
    app = await createTestApp()
  })

  beforeEach(async () => {
    await clearGraph(app)
  })

  afterAll(async () => {
    await app.close()
  })

  describe('POST /api/capabilities', () => {
    it('creates a Capability with the next ID, linked to exactly one category', async () => {
      const res = await create('Radio', 'Transmission').expect(201)
      expect(res.body).toEqual({ capabilityId: 'CAP-001', name: 'Radio', category: 'Transmission' })
      expect(
        await count(
          "MATCH (:Capability {capabilityId: 'CAP-001'})-[:BELONGS_TO_CATEGORY]->(:CapabilityCategory {name: 'Transmission'}) RETURN count(*) AS n"
        )
      ).toBe(1)
    })

    it('does not store the category as a property on the Capability', async () => {
      await create('Radio', 'Transmission').expect(201)
      const res = await runCypher(app, 'MATCH (c:Capability) RETURN keys(c) AS keys')
      expect(res.records[0].get('keys').sort()).toEqual(['capabilityId', 'name'])
    })

    it('reuses an existing category instead of creating a duplicate', async () => {
      await create('Radio', 'Transmission').expect(201)
      await create('Satellite', 'Transmission').expect(201)
      expect(
        await count("MATCH (cc:CapabilityCategory {name: 'Transmission'}) RETURN count(cc) AS n")
      ).toBe(1)
    })

    it('treats category names that differ only in case or spacing as one category', async () => {
      await create('Radio', 'Communication Service').expect(201)
      const res = await create('Messaging', '  communication   SERVICE ').expect(201)
      expect(res.body.category).toBe('Communication Service')
      expect(await count('MATCH (cc:CapabilityCategory) RETURN count(cc) AS n')).toBe(1)
      await api()
        .get('/api/capability-categories')
        .expect([{ name: 'Communication Service' }])
    })

    it('adopts a category loaded by the manual script while the app runs', async () => {
      await runCypher(app, "MERGE (:CapabilityCategory {name: 'Transmission'})")
      const res = await create('Radio', 'transmission').expect(201)
      expect(res.body.category).toBe('Transmission')
      expect(await count('MATCH (cc:CapabilityCategory) RETURN count(cc) AS n')).toBe(1)
    })

    it('stores new category names trimmed with single spaces', async () => {
      const res = await create('Radio', 'Communication    Service').expect(201)
      expect(res.body.category).toBe('Communication Service')
    })

    it('continues after the highest existing ID, including IDs from a CSV import', async () => {
      await runCypher(app, "CREATE (:Capability {capabilityId: 'CAP-006', name: 'Transport'})")
      const res = await create('Messaging', 'Communication Service').expect(201)
      expect(res.body.capabilityId).toBe('CAP-007')
    })

    it('gives concurrent creates in a new category distinct IDs and one category', async () => {
      const responses = await Promise.all(
        Array.from({ length: 5 }, (_, i) => create(`C${i}`, 'Logistics'))
      )
      expect(responses.map((r) => r.status)).toEqual([201, 201, 201, 201, 201])
      expect(new Set(responses.map((r) => r.body.capabilityId)).size).toBe(5)
      expect(await count('MATCH (cc:CapabilityCategory) RETURN count(cc) AS n')).toBe(1)
    })

    it('trims the name and category', async () => {
      const res = await create('  Radio ', ' Transmission  ').expect(201)
      expect(res.body).toMatchObject({ name: 'Radio', category: 'Transmission' })
    })

    it.each([
      {},
      { name: 'Radio' },
      { category: 'Transmission' },
      { name: ' ', category: 'Transmission' },
      { name: 'Radio', category: '' },
      { name: 'Radio', category: 'Transmission', capabilityId: 'CAP-900' },
    ])('rejects an invalid body %j', async (body) => {
      await api().post('/api/capabilities').send(body).expect(400)
    })
  })

  describe('GET /api/capabilities', () => {
    it('lists all Capabilities with their categories, ordered by ID', async () => {
      await create('Radio', 'Transmission')
      await create('Inventory Management', 'Logistics')
      await api()
        .get('/api/capabilities')
        .expect(200)
        .expect([
          { capabilityId: 'CAP-001', name: 'Radio', category: 'Transmission' },
          { capabilityId: 'CAP-002', name: 'Inventory Management', category: 'Logistics' },
        ])
    })

    it('orders IDs by number, so CAP-1000 comes after CAP-999', async () => {
      await runCypher(app, "CREATE (:Capability {capabilityId: 'CAP-1000', name: 'b'})")
      await runCypher(app, "CREATE (:Capability {capabilityId: 'CAP-999', name: 'a'})")
      const res = await api().get('/api/capabilities').expect(200)
      expect(res.body.map((c) => c.capabilityId)).toEqual(['CAP-999', 'CAP-1000'])
    })

    it('returns one Capability, or 404', async () => {
      await create('Radio', 'Transmission')
      await api()
        .get('/api/capabilities/CAP-001')
        .expect(200)
        .expect({ capabilityId: 'CAP-001', name: 'Radio', category: 'Transmission' })
      await api().get('/api/capabilities/CAP-404').expect(404)
    })
  })

  describe('PATCH /api/capabilities/:capabilityId', () => {
    it('renames a Capability', async () => {
      await create('Radio', 'Transmission')
      await api()
        .patch('/api/capabilities/CAP-001')
        .send({ name: 'HF Radio' })
        .expect(200)
        .expect({ capabilityId: 'CAP-001', name: 'HF Radio', category: 'Transmission' })
    })

    it('moves a Capability to another category, leaving exactly one link', async () => {
      await create('Voice Call', 'Transmission')
      await api()
        .patch('/api/capabilities/CAP-001')
        .send({ category: 'Communication Service' })
        .expect(200)
        .expect({ capabilityId: 'CAP-001', name: 'Voice Call', category: 'Communication Service' })
      expect(
        await count('MATCH (:Capability)-[r:BELONGS_TO_CATEGORY]->() RETURN count(r) AS n')
      ).toBe(1)
    })

    it('deletes the old category when its last Capability moves out', async () => {
      await create('Radio', 'Transmission')
      await create('Voice Call', 'Communication Service')
      await api().patch('/api/capabilities/CAP-001').send({ category: 'Space' }).expect(200)
      await api()
        .get('/api/capability-categories')
        .expect([{ name: 'Communication Service' }, { name: 'Space' }])
    })

    it('keeps the old category while other Capabilities still belong to it', async () => {
      await create('Radio', 'Transmission')
      await create('Satellite', 'Transmission')
      await api().patch('/api/capabilities/CAP-001').send({ category: 'Space' }).expect(200)
      await api()
        .get('/api/capability-categories')
        .expect([{ name: 'Space' }, { name: 'Transmission' }])
    })

    it('can rename and move at once', async () => {
      await create('Radio', 'Transmission')
      await api()
        .patch('/api/capabilities/CAP-001')
        .send({ name: 'Satellite', category: 'Space' })
        .expect(200)
        .expect({ capabilityId: 'CAP-001', name: 'Satellite', category: 'Space' })
    })

    it('moves into an existing category regardless of case', async () => {
      await create('Radio', 'Transmission')
      await create('Voice Call', 'Communication Service')
      await api()
        .patch('/api/capabilities/CAP-001')
        .send({ category: 'COMMUNICATION service' })
        .expect(200)
        .expect({ capabilityId: 'CAP-001', name: 'Radio', category: 'Communication Service' })
      expect(
        await count(
          "MATCH (cc:CapabilityCategory {nameKey: 'communication service'}) RETURN count(cc) AS n"
        )
      ).toBe(1)
    })

    it('keeps one link when moved to the category it is already in', async () => {
      await create('Radio', 'Transmission')
      await api().patch('/api/capabilities/CAP-001').send({ category: 'Transmission' }).expect(200)
      expect(await count('MATCH ()-[r:BELONGS_TO_CATEGORY]->() RETURN count(r) AS n')).toBe(1)
    })

    it('rejects an empty body and empty values', async () => {
      await create('Radio', 'Transmission')
      await api().patch('/api/capabilities/CAP-001').send({}).expect(400)
      await api().patch('/api/capabilities/CAP-001').send({ category: ' ' }).expect(400)
      await api().patch('/api/capabilities/CAP-001').send({ name: null }).expect(400)
      await api().patch('/api/capabilities/CAP-001').send({ category: null }).expect(400)
      await api()
        .get('/api/capabilities/CAP-001')
        .expect({ capabilityId: 'CAP-001', name: 'Radio', category: 'Transmission' })
    })

    it('returns 404 for an unknown ID', async () => {
      await api().patch('/api/capabilities/CAP-404').send({ name: 'x' }).expect(404)
      await api().patch('/api/capabilities/CAP-404').send({ category: 'x' }).expect(404)
      expect(await count('MATCH (cc:CapabilityCategory) RETURN count(cc) AS n')).toBe(0)
    })
  })

  describe('DELETE /api/capabilities/:capabilityId', () => {
    it('deletes the Capability and its relationships, keeping Entities', async () => {
      await create('Radio', 'Transmission')
      await runCypher(
        app,
        `MATCH (c:Capability {capabilityId: 'CAP-001'})
         CREATE (:Entity {entityId: 'ENT-001', name: 'Army HQ'})-[:HAS_CAPABILITY]->(c)`
      )
      await api().delete('/api/capabilities/CAP-001').expect(204)
      await api().get('/api/capabilities/CAP-001').expect(404)
      expect(await count('MATCH ()-[r]->() RETURN count(r) AS n')).toBe(0)
      expect(await count('MATCH (n:Entity) RETURN count(n) AS n')).toBe(1)
    })

    it('deletes the category once its last Capability is deleted', async () => {
      await create('Radio', 'Transmission')
      await create('Satellite', 'Transmission')
      await api().delete('/api/capabilities/CAP-001').expect(204)
      await api()
        .get('/api/capability-categories')
        .expect([{ name: 'Transmission' }])
      await api().delete('/api/capabilities/CAP-002').expect(204)
      await api().get('/api/capability-categories').expect([])
    })

    it('handles deleting the last Capability while another is created in its category', async () => {
      for (let round = 0; round < 20; round++) {
        await clearGraph(app)
        await create('Radio', 'Transmission').expect(201)
        const [deleted, created] = await Promise.all([
          api().delete('/api/capabilities/CAP-001'),
          create('Satellite', 'Transmission'),
        ])
        expect(deleted.status).toBe(204)
        expect(created.status).toBe(201)
        expect(
          await count(
            'MATCH (c:Capability) WHERE NOT (c)-[:BELONGS_TO_CATEGORY]->() RETURN count(c) AS n'
          )
        ).toBe(0)
      }
    })

    it('returns 404 for an unknown ID', async () => {
      await api().delete('/api/capabilities/CAP-404').expect(404)
    })
  })

  describe('GET /api/capability-categories', () => {
    it('lists categories by name', async () => {
      await create('Radio', 'Transmission')
      await create('Inventory Management', 'Logistics')
      await api()
        .get('/api/capability-categories')
        .expect(200)
        .expect([{ name: 'Logistics' }, { name: 'Transmission' }])
    })
  })

  it('lists the Capability endpoints in Swagger', async () => {
    const res = await api().get('/api/docs-json').expect(200)
    expect(Object.keys(res.body.paths)).toEqual(
      expect.arrayContaining([
        '/api/capabilities',
        '/api/capabilities/{capabilityId}',
        '/api/capability-categories',
      ])
    )
  })
})
