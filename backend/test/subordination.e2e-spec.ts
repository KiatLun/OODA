import { INestApplication } from '@nestjs/common'
import * as request from 'supertest'
import { clearGraph, createTestApp, runCypher } from './test-app'

/** The sample data from entities.csv and relationships.csv. */
const SAMPLE = `
  CREATE (hq:Entity {entityId: 'ENT-001', name: 'Army HQ'})
  CREATE (d1:Entity {entityId: 'ENT-002', name: '1st Division'})
  CREATE (d2:Entity {entityId: 'ENT-003', name: '2nd Division'})
  CREATE (b11:Entity {entityId: 'ENT-004', name: '11th Brigade'})
  CREATE (b12:Entity {entityId: 'ENT-005', name: '12th Brigade'})
  CREATE (b21:Entity {entityId: 'ENT-006', name: '21st Brigade'})
  CREATE (bn111:Entity {entityId: 'ENT-007', name: '111th Battalion'})
  CREATE (bn112:Entity {entityId: 'ENT-008', name: '112th Battalion'})
  CREATE (sig:Entity {entityId: 'ENT-009', name: 'Signals Unit'})
  CREATE (log:Entity {entityId: 'ENT-010', name: 'Logistics Unit'})
  CREATE (d1)-[:SUBORDINATE_TO]->(hq)
  CREATE (d2)-[:SUBORDINATE_TO]->(hq)
  CREATE (b11)-[:SUBORDINATE_TO]->(d1)
  CREATE (b12)-[:SUBORDINATE_TO]->(d1)
  CREATE (b21)-[:SUBORDINATE_TO]->(d2)
  CREATE (bn111)-[:SUBORDINATE_TO]->(b11)
  CREATE (bn112)-[:SUBORDINATE_TO]->(b11)
  CREATE (sig)-[:SUBORDINATE_TO]->(d1)
  CREATE (log)-[:SUBORDINATE_TO]->(d2)
`

describe('Subordination (e2e)', () => {
  let app: INestApplication
  const api = () => request(app.getHttpServer())
  const ids = (body: { entityId: string }[]) => body.map((e) => e.entityId)
  const superiorsOf = async (entityId: string) =>
    (
      await runCypher(
        app,
        'MATCH (:Entity {entityId: $entityId})-[:SUBORDINATE_TO]->(s) RETURN s.entityId AS id',
        { entityId }
      )
    ).records.map((r) => r.get('id'))
  const setSuperior = (entityId: string, superiorId: string) =>
    api().put(`/api/entities/${entityId}/superior`).send({ superiorId })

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

  describe('GET /api/entities/:entityId/chain-of-command', () => {
    it('returns the superiors nearest first, up to the top', async () => {
      const res = await api().get('/api/entities/ENT-007/chain-of-command').expect(200)
      expect(res.body).toEqual([
        { entityId: 'ENT-004', name: '11th Brigade' },
        { entityId: 'ENT-002', name: '1st Division' },
        { entityId: 'ENT-001', name: 'Army HQ' },
      ])
    })

    it('is empty for a top-level Entity', async () => {
      await api().get('/api/entities/ENT-001/chain-of-command').expect(200).expect([])
    })

    it('returns 404 for an unknown Entity', async () => {
      await api().get('/api/entities/ENT-404/chain-of-command').expect(404)
    })
  })

  describe('GET /api/entities/:entityId/subordinates', () => {
    it('returns only the Entities directly below by default', async () => {
      const res = await api().get('/api/entities/ENT-002/subordinates').expect(200)
      expect(res.body).toEqual([
        { entityId: 'ENT-004', name: '11th Brigade', superiorId: 'ENT-002' },
        { entityId: 'ENT-005', name: '12th Brigade', superiorId: 'ENT-002' },
        { entityId: 'ENT-009', name: 'Signals Unit', superiorId: 'ENT-002' },
      ])
    })

    it('returns every Entity below with scope=all, each with its own superior', async () => {
      const res = await api().get('/api/entities/ENT-002/subordinates?scope=all').expect(200)
      expect(res.body).toEqual([
        { entityId: 'ENT-004', name: '11th Brigade', superiorId: 'ENT-002' },
        { entityId: 'ENT-005', name: '12th Brigade', superiorId: 'ENT-002' },
        { entityId: 'ENT-007', name: '111th Battalion', superiorId: 'ENT-004' },
        { entityId: 'ENT-008', name: '112th Battalion', superiorId: 'ENT-004' },
        { entityId: 'ENT-009', name: 'Signals Unit', superiorId: 'ENT-002' },
      ])
    })

    it('returns all nine Entities below Army HQ', async () => {
      const res = await api().get('/api/entities/ENT-001/subordinates?scope=all').expect(200)
      expect(res.body).toHaveLength(9)
    })

    it('is empty for an Entity with nothing below it', async () => {
      await api().get('/api/entities/ENT-007/subordinates?scope=all').expect(200).expect([])
    })

    it('rejects an unknown scope', async () => {
      await api().get('/api/entities/ENT-002/subordinates?scope=everything').expect(400)
    })

    it('returns 404 for an unknown Entity', async () => {
      await api().get('/api/entities/ENT-404/subordinates').expect(404)
    })
  })

  describe('PUT /api/entities/:entityId/superior', () => {
    it('moves an Entity, leaving exactly one superior, and returns the new chain', async () => {
      const res = await setSuperior('ENT-004', 'ENT-003').expect(200)
      expect(ids(res.body)).toEqual(['ENT-003', 'ENT-001'])
      expect(await superiorsOf('ENT-004')).toEqual(['ENT-003'])
      const moved = await api().get('/api/entities/ENT-007/chain-of-command')
      expect(ids(moved.body)).toEqual(['ENT-004', 'ENT-003', 'ENT-001'])
    })

    it('sets a superior for a top-level Entity', async () => {
      await runCypher(app, "CREATE (:Entity {entityId: 'ENT-011', name: 'New Unit'})")
      await setSuperior('ENT-011', 'ENT-006').expect(200)
      expect(await superiorsOf('ENT-011')).toEqual(['ENT-006'])
    })

    it('is a no-op when set to the current superior', async () => {
      await setSuperior('ENT-004', 'ENT-002').expect(200)
      expect(await superiorsOf('ENT-004')).toEqual(['ENT-002'])
    })

    it('rejects making an Entity subordinate to itself, changing nothing', async () => {
      const res = await setSuperior('ENT-004', 'ENT-004').expect(409)
      expect(res.body.message).toMatch(/itself/)
      expect(await superiorsOf('ENT-004')).toEqual(['ENT-002'])
    })

    it.each([
      ['a direct subordinate', 'ENT-004'],
      ['an indirect subordinate', 'ENT-007'],
    ])('rejects placing an Entity under %s, changing nothing', async (_, below) => {
      const res = await setSuperior('ENT-002', below).expect(409)
      expect(res.body.message).toMatch(/below/)
      expect(await superiorsOf('ENT-002')).toEqual(['ENT-001'])
    })

    it('returns 404 when the Entity or the superior does not exist', async () => {
      const unknownEntity = await setSuperior('ENT-404', 'ENT-001').expect(404)
      expect(unknownEntity.body.message).toMatch(/ENT-404/)
      const unknownSuperior = await setSuperior('ENT-004', 'ENT-404').expect(404)
      expect(unknownSuperior.body.message).toMatch(/Superior/)
      expect(await superiorsOf('ENT-004')).toEqual(['ENT-002'])
    })

    it.each([{}, { superiorId: '' }, { superiorId: 7 }, { superiorId: 'ENT-001', x: 1 }])(
      'rejects an invalid body %j',
      async (body) => {
        await api().put('/api/entities/ENT-004/superior').send(body).expect(400)
      }
    )

    it('never creates a loop when two opposite moves happen at once', async () => {
      for (let round = 0; round < 10; round++) {
        await clearGraph(app)
        await runCypher(
          app,
          "CREATE (:Entity {entityId: 'ENT-A', name: 'A'}), (:Entity {entityId: 'ENT-B', name: 'B'})"
        )
        const [ab, ba] = await Promise.all([
          setSuperior('ENT-A', 'ENT-B'),
          setSuperior('ENT-B', 'ENT-A'),
        ])
        expect([ab.status, ba.status].sort()).toEqual([200, 409])
        const loops = await runCypher(
          app,
          'MATCH (e:Entity)-[:SUBORDINATE_TO*1..]->(e) RETURN count(e) AS n'
        )
        expect(loops.records[0].get('n').toNumber()).toBe(0)
      }
    })
  })

  describe('hand-loaded data the API would never create', () => {
    it('never lists an Entity as its own subordinate when a loop was loaded', async () => {
      await runCypher(
        app,
        "MATCH (b:Entity {entityId: 'ENT-002'}), (bn:Entity {entityId: 'ENT-007'}) CREATE (b)-[:SUBORDINATE_TO]->(bn)"
      )
      const res = await api().get('/api/entities/ENT-002/subordinates?scope=all').expect(200)
      expect(ids(res.body)).not.toContain('ENT-002')
    })

    it('gives each subordinate a superior inside the subtree', async () => {
      await runCypher(
        app,
        "MATCH (bn:Entity {entityId: 'ENT-007'}), (d2:Entity {entityId: 'ENT-003'}) CREATE (bn)-[:SUBORDINATE_TO]->(d2)"
      )
      const res = await api().get('/api/entities/ENT-002/subordinates?scope=all').expect(200)
      const bn = res.body.find((e) => e.entityId === 'ENT-007')
      expect(bn.superiorId).toBe('ENT-004')
    })
  })

  it('handles an Entity deleted while it is being moved', async () => {
    for (let round = 0; round < 10; round++) {
      await clearGraph(app)
      await runCypher(app, SAMPLE)
      const [moved, deleted] = await Promise.all([
        setSuperior('ENT-004', 'ENT-003'),
        api().delete('/api/entities/ENT-004'),
      ])
      expect(deleted.status).toBe(204)
      expect([200, 404]).toContain(moved.status)
      expect(
        (
          await runCypher(app, "MATCH (e:Entity {entityId: 'ENT-004'}) RETURN count(e) AS n")
        ).records[0]
          .get('n')
          .toNumber()
      ).toBe(0)
    }
  })

  describe('DELETE /api/entities/:entityId/superior', () => {
    it('makes the Entity top-level, keeping what is below it', async () => {
      await api().delete('/api/entities/ENT-004/superior').expect(204)
      await api().get('/api/entities/ENT-004/chain-of-command').expect([])
      const below = await api().get('/api/entities/ENT-004/subordinates')
      expect(ids(below.body)).toEqual(['ENT-007', 'ENT-008'])
    })

    it('succeeds for an Entity that is already top-level', async () => {
      await api().delete('/api/entities/ENT-001/superior').expect(204)
    })

    it('returns 404 for an unknown Entity', async () => {
      await api().delete('/api/entities/ENT-404/superior').expect(404)
    })
  })

  it('lists the Subordination endpoints in Swagger', async () => {
    const res = await api().get('/api/docs-json').expect(200)
    expect(Object.keys(res.body.paths)).toEqual(
      expect.arrayContaining([
        '/api/entities/{entityId}/superior',
        '/api/entities/{entityId}/chain-of-command',
        '/api/entities/{entityId}/subordinates',
      ])
    )
  })
})
