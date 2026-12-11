import { INestApplication } from '@nestjs/common'
import * as request from 'supertest'
import { clearGraph, createTestApp, runCypher } from './test-app'

/** Part of the sample data: Signals Unit and two Entities, with shared Capabilities. */
const SAMPLE = `
  CREATE (hq:Entity {entityId: 'ENT-001', name: 'Army HQ'})
  CREATE (sig:Entity {entityId: 'ENT-009', name: 'Signals Unit'})
  CREATE (bn:Entity {entityId: 'ENT-007', name: '111th Battalion'})
  CREATE (tx:CapabilityCategory {name: 'Transmission', nameKey: 'transmission'})
  CREATE (cs:CapabilityCategory {name: 'Communication Service', nameKey: 'communication service'})
  CREATE (radio:Capability {capabilityId: 'CAP-001', name: 'Radio'})-[:BELONGS_TO_CATEGORY]->(tx)
  CREATE (sat:Capability {capabilityId: 'CAP-002', name: 'Satellite'})-[:BELONGS_TO_CATEGORY]->(tx)
  CREATE (msg:Capability {capabilityId: 'CAP-004', name: 'Messaging'})-[:BELONGS_TO_CATEGORY]->(cs)
  CREATE (sig)-[:HAS_CAPABILITY]->(radio)
  CREATE (sig)-[:HAS_CAPABILITY]->(sat)
  CREATE (sig)-[:HAS_CAPABILITY]->(msg)
  CREATE (bn)-[:HAS_CAPABILITY]->(radio)
`

describe('Entity capabilities (e2e)', () => {
  let app: INestApplication
  const api = () => request(app.getHttpServer())
  const count = async (cypher: string) =>
    (await runCypher(app, cypher)).records[0].get('n').toNumber()

  beforeAll(async () => {
    app = await createTestApp()
  })

  beforeEach(async () => {
    await clearGraph(app)
    await runCypher(app, SAMPLE)
  })

  afterAll(async () => {
    await app.close()
  })

  describe('GET /api/entities/:entityId/capabilities', () => {
    it("lists the Entity's Capabilities with their categories, ordered by ID", async () => {
      await api()
        .get('/api/entities/ENT-009/capabilities')
        .expect(200)
        .expect([
          { capabilityId: 'CAP-001', name: 'Radio', category: 'Transmission' },
          { capabilityId: 'CAP-002', name: 'Satellite', category: 'Transmission' },
          { capabilityId: 'CAP-004', name: 'Messaging', category: 'Communication Service' },
        ])
    })

    it('is empty for an Entity with no Capabilities', async () => {
      await api().get('/api/entities/ENT-001/capabilities').expect(200).expect([])
    })

    it('returns 404 for an unknown Entity', async () => {
      await api().get('/api/entities/ENT-404/capabilities').expect(404)
    })
  })

  describe('GET /api/entities/:entityId/capability-categories', () => {
    it('works out the categories from the Capabilities, once each, by name', async () => {
      await api()
        .get('/api/entities/ENT-009/capability-categories')
        .expect(200)
        .expect([{ name: 'Communication Service' }, { name: 'Transmission' }])
    })

    it("reflects a Capability's category change immediately", async () => {
      await api().patch('/api/capabilities/CAP-004').send({ category: 'Transmission' }).expect(200)
      await api()
        .get('/api/entities/ENT-009/capability-categories')
        .expect([{ name: 'Transmission' }])
    })

    it('is empty for an Entity with no Capabilities, and 404 for an unknown one', async () => {
      await api().get('/api/entities/ENT-001/capability-categories').expect(200).expect([])
      await api().get('/api/entities/ENT-404/capability-categories').expect(404)
    })

    it('never stores a HAS_CAPABILITY_CATEGORY relationship', async () => {
      await api().put('/api/entities/ENT-001/capabilities/CAP-004').expect(200)
      await api().get('/api/entities/ENT-001/capability-categories').expect(200)
      expect(await count('MATCH ()-[r:HAS_CAPABILITY_CATEGORY]->() RETURN count(r) AS n')).toBe(0)
    })
  })

  describe('PUT /api/entities/:entityId/capabilities/:capabilityId', () => {
    it("adds a shared Capability and returns the Entity's Capabilities", async () => {
      const res = await api().put('/api/entities/ENT-001/capabilities/CAP-002').expect(200)
      expect(res.body).toEqual([
        { capabilityId: 'CAP-002', name: 'Satellite', category: 'Transmission' },
      ])
      expect(
        await count("MATCH (c:Capability {capabilityId: 'CAP-002'}) RETURN count(c) AS n")
      ).toBe(1)
    })

    it('adding the same Capability twice results in one relationship', async () => {
      await api().put('/api/entities/ENT-001/capabilities/CAP-002').expect(200)
      await api().put('/api/entities/ENT-001/capabilities/CAP-002').expect(200)
      expect(
        await count(
          "MATCH (:Entity {entityId: 'ENT-001'})-[r:HAS_CAPABILITY]->(:Capability {capabilityId: 'CAP-002'}) RETURN count(r) AS n"
        )
      ).toBe(1)
    })

    it('results in one relationship when the same add happens at once', async () => {
      await Promise.all(
        Array.from({ length: 5 }, () => api().put('/api/entities/ENT-001/capabilities/CAP-002'))
      )
      expect(
        await count(
          "MATCH (:Entity {entityId: 'ENT-001'})-[r:HAS_CAPABILITY]->() RETURN count(r) AS n"
        )
      ).toBe(1)
    })

    it('returns 404 for an unknown Entity or Capability, changing nothing', async () => {
      const entity = await api().put('/api/entities/ENT-404/capabilities/CAP-001').expect(404)
      expect(entity.body.message).toMatch(/Entity ENT-404/)
      const capability = await api().put('/api/entities/ENT-001/capabilities/CAP-404').expect(404)
      expect(capability.body.message).toMatch(/Capability CAP-404/)
      expect(await count('MATCH ()-[r:HAS_CAPABILITY]->() RETURN count(r) AS n')).toBe(4)
    })

    it('names the Entity when both are unknown', async () => {
      const res = await api().put('/api/entities/ENT-404/capabilities/CAP-404').expect(404)
      expect(res.body.message).toMatch(/Entity ENT-404/)
    })

    it('never fails with 500 when racing a delete of the Entity or the Capability', async () => {
      for (let round = 0; round < 5; round++) {
        await clearGraph(app)
        await runCypher(app, SAMPLE)
        const [addToEntity, deleteEntity, addCapability, deleteCapability] = await Promise.all([
          api().put('/api/entities/ENT-001/capabilities/CAP-002'),
          api().delete('/api/entities/ENT-001'),
          api().put('/api/entities/ENT-007/capabilities/CAP-004'),
          api().delete('/api/capabilities/CAP-004'),
        ])
        expect([200, 404]).toContain(addToEntity.status)
        expect(deleteEntity.status).toBe(204)
        expect([200, 404]).toContain(addCapability.status)
        expect(deleteCapability.status).toBe(204)
        expect(
          await count("MATCH (:Entity {entityId: 'ENT-001'})-[r]-() RETURN count(r) AS n")
        ).toBe(0)
      }
    })
  })

  describe('DELETE /api/entities/:entityId/capabilities/:capabilityId', () => {
    it('removes only that relationship, keeping the shared Capability', async () => {
      await api().delete('/api/entities/ENT-009/capabilities/CAP-001').expect(204)
      const res = await api().get('/api/entities/ENT-009/capabilities')
      expect(res.body.map((c) => c.capabilityId)).toEqual(['CAP-002', 'CAP-004'])
      const other = await api().get('/api/entities/ENT-007/capabilities')
      expect(other.body.map((c) => c.capabilityId)).toEqual(['CAP-001'])
      await api().get('/api/capabilities/CAP-001').expect(200)
    })

    it('succeeds when the Entity does not have the Capability', async () => {
      await api().delete('/api/entities/ENT-001/capabilities/CAP-001').expect(204)
    })

    it('returns 404 for an unknown Entity or Capability, changing nothing', async () => {
      const entity = await api().delete('/api/entities/ENT-404/capabilities/CAP-001').expect(404)
      expect(entity.body.message).toMatch(/Entity ENT-404/)
      const capability = await api()
        .delete('/api/entities/ENT-009/capabilities/CAP-404')
        .expect(404)
      expect(capability.body.message).toMatch(/Capability CAP-404/)
      expect(await count('MATCH ()-[r:HAS_CAPABILITY]->() RETURN count(r) AS n')).toBe(4)
    })
  })

  it('lists the Entity capability endpoints in Swagger', async () => {
    const res = await api().get('/api/docs-json').expect(200)
    expect(Object.keys(res.body.paths)).toEqual(
      expect.arrayContaining([
        '/api/entities/{entityId}/capabilities',
        '/api/entities/{entityId}/capabilities/{capabilityId}',
        '/api/entities/{entityId}/capability-categories',
      ])
    )
  })
})
