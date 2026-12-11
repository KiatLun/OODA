import { INestApplication } from '@nestjs/common'
import { readFileSync } from 'fs'
import { join } from 'path'
import * as request from 'supertest'
import { clearGraph, createTestApp, runCypher } from './test-app'

/** Louis's sample files, as loaded by the manual ingestion script. */
const sample = (name: string) => readFileSync(join(__dirname, 'fixtures/csv', name))
const ENTITIES = sample('entities.csv')
const CAPABILITIES = sample('capabilities.csv')

describe('CSV import (e2e)', () => {
  let app: INestApplication
  const api = () => request(app.getHttpServer())
  const count = async (cypher: string) =>
    (await runCypher(app, cypher)).records[0].get('n').toNumber()
  const nodeCount = () => count('MATCH (n) RETURN count(n) AS n')
  const relCount = () => count('MATCH ()-[r]->() RETURN count(r) AS n')

  const upload = (files: { entities?: Buffer | string; capabilities?: Buffer | string }) => {
    let req = api().post('/api/imports/csv')
    if (files.entities !== undefined) {
      req = req.attach('entities', Buffer.from(files.entities), 'entities.csv')
    }
    if (files.capabilities !== undefined) {
      req = req.attach('capabilities', Buffer.from(files.capabilities), 'capabilities.csv')
    }
    return req
  }

  const categoriesOfCapabilities = async () => {
    const result = await runCypher(
      app,
      `MATCH (c:Capability)-[:BELONGS_TO_CATEGORY]->(cat:CapabilityCategory)
       RETURN c.capabilityId AS id, cat.name AS category ORDER BY id`
    )
    return Object.fromEntries(result.records.map((r) => [r.get('id'), r.get('category')]))
  }

  beforeAll(async () => {
    app = await createTestApp()
  })

  beforeEach(async () => {
    await clearGraph(app)
  })

  afterAll(async () => {
    await app.close()
  })

  describe('the sample files', () => {
    it('produce the same nodes and categories as the manual script', async () => {
      const res = await upload({ entities: ENTITIES, capabilities: CAPABILITIES }).expect(200)
      expect(res.body).toEqual({
        entities: { created: 10, updated: 0, unchanged: 0 },
        capabilities: { created: 6, updated: 0, unchanged: 0 },
      })

      const entities = await api().get('/api/entities').expect(200)
      expect(entities.body).toHaveLength(10)
      expect(entities.body[0]).toEqual({ entityId: 'ENT-001', name: 'Army HQ' })
      expect(entities.body[9]).toEqual({ entityId: 'ENT-010', name: 'Logistics Unit' })

      const categories = await api().get('/api/capability-categories').expect(200)
      expect(categories.body.map((c) => c.name)).toEqual([
        'Communication Service',
        'Logistics',
        'Transmission',
      ])
      expect(await categoriesOfCapabilities()).toEqual({
        'CAP-001': 'Transmission',
        'CAP-002': 'Transmission',
        'CAP-003': 'Communication Service',
        'CAP-004': 'Communication Service',
        'CAP-005': 'Logistics',
        'CAP-006': 'Logistics',
      })
      expect(await nodeCount()).toBe(19)
      expect(await relCount()).toBe(6)
      expect(
        await count('MATCH (c:Capability) WHERE c.category IS NOT NULL RETURN count(c) AS n')
      ).toBe(0)
    })

    it('change nothing when uploaded again', async () => {
      await upload({ entities: ENTITIES, capabilities: CAPABILITIES }).expect(200)
      const again = await upload({ entities: ENTITIES, capabilities: CAPABILITIES }).expect(200)
      expect(again.body).toEqual({
        entities: { created: 0, updated: 0, unchanged: 10 },
        capabilities: { created: 0, updated: 0, unchanged: 6 },
      })
      expect(await nodeCount()).toBe(19)
      expect(await relCount()).toBe(6)
    })

    it('can be uploaded one at a time', async () => {
      const res = await upload({ capabilities: CAPABILITIES }).expect(200)
      expect(res.body).toEqual({ capabilities: { created: 6, updated: 0, unchanged: 0 } })
      expect(await count('MATCH (e:Entity) RETURN count(e) AS n')).toBe(0)
    })
  })

  describe('updates', () => {
    beforeEach(async () => {
      await upload({ entities: ENTITIES, capabilities: CAPABILITIES }).expect(200)
    })

    it('renames existing Entities and adds new ones, deleting nothing', async () => {
      const res = await upload({
        entities: 'entityId,name\nENT-001,Joint HQ\nENT-002,1st Division\nENT-020,New Unit\n',
      }).expect(200)
      expect(res.body.entities).toEqual({ created: 1, updated: 1, unchanged: 1 })
      await api()
        .get('/api/entities/ENT-001')
        .expect(200, { entityId: 'ENT-001', name: 'Joint HQ' })
      await api().get('/api/entities/ENT-020').expect(200)
      expect(await count('MATCH (e:Entity) RETURN count(e) AS n')).toBe(11)
    })

    it('moves a Capability to a new category and leaves no empty category behind', async () => {
      const res = await upload({
        capabilities:
          'capabilityId,name,category\nCAP-005,Inventory Management,Supply\nCAP-006,Transport,Supply\n',
      }).expect(200)
      expect(res.body.capabilities).toEqual({ created: 0, updated: 2, unchanged: 0 })
      const categories = await api().get('/api/capability-categories').expect(200)
      expect(categories.body.map((c) => c.name)).toEqual([
        'Communication Service',
        'Supply',
        'Transmission',
      ])
      await api()
        .get('/api/capabilities/CAP-006')
        .expect(200, { capabilityId: 'CAP-006', name: 'Transport', category: 'Supply' })
      expect(
        await count('MATCH (:Capability)-[r:BELONGS_TO_CATEGORY]->() RETURN count(r) AS n')
      ).toBe(6)
    })

    it('matches category names ignoring case and spaces, keeping the existing spelling', async () => {
      const res = await upload({
        capabilities:
          'capabilityId,name,category\nCAP-001,Radio,  TRANSMISSION \nCAP-007,Morse,communication   service\n',
      }).expect(200)
      expect(res.body.capabilities).toEqual({ created: 1, updated: 0, unchanged: 1 })
      const categories = await api().get('/api/capability-categories').expect(200)
      expect(categories.body.map((c) => c.name)).toEqual([
        'Communication Service',
        'Logistics',
        'Transmission',
      ])
      expect((await categoriesOfCapabilities())['CAP-007']).toBe('Communication Service')
    })

    it('uses the first spelling in the file for a new category', async () => {
      await upload({
        capabilities:
          'capabilityId,name,category\nCAP-010,Drone,Air  Recce\nCAP-011,Plane,AIR RECCE\n',
      }).expect(200)
      expect(await categoriesOfCapabilities()).toMatchObject({
        'CAP-010': 'Air Recce',
        'CAP-011': 'Air Recce',
      })
    })

    it('finds a category loaded by hand without a key', async () => {
      await runCypher(
        app,
        `MATCH (c:Capability {capabilityId: 'CAP-005'})-[r:BELONGS_TO_CATEGORY]->()
         DELETE r
         CREATE (c)-[:BELONGS_TO_CATEGORY]->(:CapabilityCategory {name: 'Medical'})`
      )
      await upload({
        capabilities: 'capabilityId,name,category\nCAP-012,Field Hospital,medical\n',
      }).expect(200)
      expect(
        await count(
          "MATCH (cat:CapabilityCategory) WHERE toLower(cat.name) = 'medical' RETURN count(cat) AS n"
        )
      ).toBe(1)
      expect((await categoriesOfCapabilities())['CAP-012']).toBe('Medical')
    })
    it('adopts a hand-loaded category whose name has extra spaces', async () => {
      // A parameter, because the query runner collapses spaces in query text.
      await runCypher(app, 'CREATE (:CapabilityCategory {name: $name})', {
        name: 'Long  Range Comms',
      })
      await upload({
        capabilities: 'capabilityId,name,category\nCAP-013,HF Radio,long range comms\n',
      }).expect(200)
      expect(
        await count(
          "MATCH (cat:CapabilityCategory) WHERE cat.name STARTS WITH 'Long' RETURN count(cat) AS n"
        )
      ).toBe(1)
      expect((await categoriesOfCapabilities())['CAP-013']).toBe('Long  Range Comms')
    })

    it('still imports when hand-loaded categories clash with each other or an existing one', async () => {
      await runCypher(
        app,
        "CREATE (:CapabilityCategory {name: 'Medical'}), (:CapabilityCategory {name: 'MEDICAL'}), (:CapabilityCategory {name: 'transmission'})"
      )
      await upload({
        capabilities:
          'capabilityId,name,category\nCAP-012,Field Hospital,Medical\nCAP-014,Relay,Transmission\n',
      }).expect(200)
      expect((await categoriesOfCapabilities())['CAP-014']).toBe('Transmission')
      expect(
        await count("MATCH (cat:CapabilityCategory {nameKey: 'medical'}) RETURN count(cat) AS n")
      ).toBe(1)
    })

    it('updates a Capability whose name alone changed', async () => {
      const res = await upload({
        capabilities: 'capabilityId,name,category\nCAP-001,HF Radio,Transmission\n',
      }).expect(200)
      expect(res.body.capabilities).toEqual({ created: 0, updated: 1, unchanged: 0 })
      await api()
        .get('/api/capabilities/CAP-001')
        .expect(200, { capabilityId: 'CAP-001', name: 'HF Radio', category: 'Transmission' })
    })
  })

  it('imports files larger than one batch', async () => {
    const rows = Array.from({ length: 2500 }, (_, i) => `ENT-${i + 1},Unit ${i + 1}`)
    const res = await upload({ entities: `entityId,name\n${rows.join('\n')}\n` }).expect(200)
    expect(res.body.entities).toEqual({ created: 2500, updated: 0, unchanged: 0 })
    const again = await upload({
      entities: `entityId,name\n${rows.join('\n').replace('ENT-2500,Unit 2500', 'ENT-2500,Renamed')}\n`,
    }).expect(200)
    expect(again.body.entities).toEqual({ created: 0, updated: 1, unchanged: 2499 })
    expect(await count('MATCH (e:Entity) RETURN count(e) AS n')).toBe(2500)
  })

  it('keeps file IDs, and later generated IDs follow them', async () => {
    await upload({ entities: ENTITIES, capabilities: CAPABILITIES }).expect(200)
    const entity = await api().post('/api/entities').send({ name: 'New Unit' }).expect(201)
    expect(entity.body.entityId).toBe('ENT-011')
    const capability = await api()
      .post('/api/capabilities')
      .send({ name: 'Drone', category: 'Recce' })
      .expect(201)
    expect(capability.body.capabilityId).toBe('CAP-007')
  })

  describe('rejected uploads', () => {
    it('write nothing and report every bad row with its line number', async () => {
      const res = await upload({
        entities: ENTITIES,
        capabilities:
          'capabilityId,name,category\nCAP-001,Radio,Transmission\nCAP-002,,Transmission\nCAP-001,Radio again,Transmission\n',
      }).expect(400)
      expect(res.body.message).toBe('The CSV import was rejected and nothing was written')
      expect(res.body.errors).toEqual([
        { file: 'capabilities.csv', line: 3, message: 'name is empty' },
        { file: 'capabilities.csv', line: 4, message: 'capabilityId CAP-001 is already on line 2' },
      ])
      expect(await nodeCount()).toBe(0)
    })

    it('report a bad header', async () => {
      const res = await upload({ entities: 'id,name\nENT-001,Army HQ\n' }).expect(400)
      expect(res.body.errors).toEqual([
        { file: 'entities.csv', line: 1, message: 'The header must be entityId,name, got id,name' },
      ])
    })

    it('need at least one file', async () => {
      const res = await api().post('/api/imports/csv').expect(400)
      expect(res.body.message).toMatch(/at least one file/)
    })

    it('refuse files over 10 MB', async () => {
      const big = 'entityId,name\n' + 'ENT-001,' + 'x'.repeat(10 * 1024 * 1024) + '\n'
      await upload({ entities: big }).expect(413)
      expect(await nodeCount()).toBe(0)
    })

    it('refuse unknown upload fields', async () => {
      await api()
        .post('/api/imports/csv')
        .attach('units', Buffer.from('entityId,name\n'), 'units.csv')
        .expect(400)
    })
  })

  it('creates no duplicates when the same upload runs twice at once', async () => {
    const results = await Promise.all([
      upload({ entities: ENTITIES, capabilities: CAPABILITIES }),
      upload({ entities: ENTITIES, capabilities: CAPABILITIES }),
      upload({ entities: ENTITIES, capabilities: CAPABILITIES }),
    ])
    expect(results.map((r) => r.status)).toEqual([200, 200, 200])
    expect(await nodeCount()).toBe(19)
    expect(await relCount()).toBe(6)
  })

  it('lists the import endpoint in Swagger', async () => {
    const res = await api().get('/api/docs-json').expect(200)
    const operation = res.body.paths['/api/imports/csv'].post
    expect(Object.keys(operation.requestBody.content)).toEqual(['multipart/form-data'])
    expect(
      Object.keys(operation.requestBody.content['multipart/form-data'].schema.properties)
    ).toEqual(['entities', 'capabilities'])
  })
})
