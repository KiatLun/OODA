import { INestApplication } from '@nestjs/common'
import { readFileSync } from 'fs'
import { join } from 'path'
import * as request from 'supertest'
import { clearGraph, createTestApp, runCypher } from './test-app'

/** Louis's four sample files, as loaded by the manual ingestion script. */
const SAMPLE = {
  entities: ['entities.csv', 'entities'],
  capabilities: ['capabilities.csv', 'capabilities'],
  relationships: ['relationships.csv', 'relationships'],
  entityCapabilities: ['entity_capabilities.csv', 'entityCapabilities'],
} as const
type Field = keyof typeof SAMPLE
const sample = (field: Field) => readFileSync(join(__dirname, 'fixtures/csv', SAMPLE[field][0]))
const ALL_FIELDS = Object.keys(SAMPLE) as Field[]
const RELATIONSHIPS_HEADER = 'sourceEntityId,relationshipType,targetEntityId\n'

describe('CSV import of relationships and Entity capabilities (e2e)', () => {
  let app: INestApplication
  const api = () => request(app.getHttpServer())
  const count = async (cypher: string) =>
    (await runCypher(app, cypher)).records[0].get('n').toNumber()

  /** Attaches files in the given order; values default to the sample files. */
  const upload = (files: Partial<Record<Field, Buffer | string>>, order = ALL_FIELDS) => {
    let req = api().post('/api/imports/csv')
    for (const field of order) {
      if (files[field] === undefined) continue
      req = req.attach(field, Buffer.from(files[field] as Buffer | string), SAMPLE[field][0])
    }
    return req
  }
  const uploadSample = (order = ALL_FIELDS) =>
    upload(Object.fromEntries(ALL_FIELDS.map((f) => [f, sample(f)])), order)

  /** Every domain relationship as text, to compare whole graphs. */
  const graphSnapshot = async () => {
    const result = await runCypher(
      app,
      `MATCH (a)-[r]->(b)
       RETURN coalesce(a.entityId, a.capabilityId) + ' ' + type(r) + ' ' +
              coalesce(b.entityId, b.capabilityId, b.name) AS edge
       ORDER BY edge`
    )
    return result.records.map((r) => r.get('edge'))
  }
  const superiorOf = async (entityId: string) => {
    const result = await runCypher(
      app,
      'MATCH (:Entity {entityId: $entityId})-[:SUBORDINATE_TO]->(s) RETURN collect(s.entityId) AS ids',
      { entityId }
    )
    return result.records[0].get('ids')
  }
  const loopCount = () =>
    count('MATCH (e:Entity) WHERE EXISTS { (e)-[:SUBORDINATE_TO*1..]->(e) } RETURN count(e) AS n')

  beforeAll(async () => {
    app = await createTestApp()
  })

  beforeEach(async () => {
    await clearGraph(app)
  })

  afterAll(async () => {
    await app.close()
  })

  describe('all four sample files', () => {
    it("match the manual script's result in an empty database", async () => {
      const res = await uploadSample().expect(200)
      expect(res.body).toEqual({
        entities: { created: 10, updated: 0, unchanged: 0 },
        capabilities: { created: 6, updated: 0, unchanged: 0 },
        relationships: { created: 9, updated: 0, unchanged: 0 },
        entityCapabilities: { created: 15, updated: 0, unchanged: 0 },
      })
      expect(await count('MATCH ()-[r:SUBORDINATE_TO]->() RETURN count(r) AS n')).toBe(9)
      expect(await count('MATCH ()-[r:HAS_CAPABILITY]->() RETURN count(r) AS n')).toBe(15)
      expect(await count('MATCH ()-[r:HAS_CAPABILITY_CATEGORY]->() RETURN count(r) AS n')).toBe(0)

      const chain = await api().get('/api/entities/ENT-007/chain-of-command').expect(200)
      expect(chain.body.map((e) => e.entityId)).toEqual(['ENT-004', 'ENT-002', 'ENT-001'])
      const categories = await api().get('/api/entities/ENT-009/capability-categories').expect(200)
      expect(categories.body).toEqual([{ name: 'Communication Service' }, { name: 'Transmission' }])
    })

    it('give the same result whatever order they are attached in', async () => {
      await uploadSample().expect(200)
      const inOrder = await graphSnapshot()
      await clearGraph(app)
      await uploadSample([...ALL_FIELDS].reverse()).expect(200)
      expect(await graphSnapshot()).toEqual(inOrder)
    })

    it('change nothing when uploaded again', async () => {
      await uploadSample().expect(200)
      const before = await graphSnapshot()
      const again = await uploadSample().expect(200)
      expect(again.body.relationships).toEqual({ created: 0, updated: 0, unchanged: 9 })
      expect(again.body.entityCapabilities).toEqual({ created: 0, updated: 0, unchanged: 15 })
      expect(await graphSnapshot()).toEqual(before)
    })
  })

  describe('with the sample already loaded', () => {
    beforeEach(async () => {
      await uploadSample().expect(200)
    })

    it('moves an Entity, leaving exactly one superior', async () => {
      const res = await upload({
        relationships: RELATIONSHIPS_HEADER + 'ENT-009,SUBORDINATE_TO,ENT-003\n',
      }).expect(200)
      expect(res.body).toEqual({ relationships: { created: 0, updated: 1, unchanged: 0 } })
      expect(await superiorOf('ENT-009')).toEqual(['ENT-003'])
    })

    it('links Entities and Capabilities added by the same upload', async () => {
      const res = await upload({
        entities: 'entityId,name\nENT-011,3rd Division\n',
        capabilities: 'capabilityId,name,category\nCAP-007,Drone,Recce\n',
        relationships: RELATIONSHIPS_HEADER + 'ENT-011,SUBORDINATE_TO,ENT-001\n',
        entityCapabilities: 'entityId,capabilityId\nENT-011,CAP-007\nENT-011,CAP-001\n',
      }).expect(200)
      expect(res.body.entityCapabilities).toEqual({ created: 2, updated: 0, unchanged: 0 })
      expect(await superiorOf('ENT-011')).toEqual(['ENT-001'])
    })

    it('keeps Capabilities not in the file (never deletes links)', async () => {
      await upload({ entityCapabilities: 'entityId,capabilityId\nENT-009,CAP-003\n' }).expect(200)
      const res = await api().get('/api/entities/ENT-009/capabilities').expect(200)
      expect(res.body.map((c) => c.capabilityId)).toEqual([
        'CAP-001',
        'CAP-002',
        'CAP-003',
        'CAP-004',
      ])
    })

    it('rejects a move that would create a loop, writing nothing', async () => {
      const before = await graphSnapshot()
      const res = await upload({
        entities: 'entityId,name\nENT-001,Renamed HQ\n',
        relationships:
          RELATIONSHIPS_HEADER + 'ENT-003,SUBORDINATE_TO,ENT-001\nENT-001,SUBORDINATE_TO,ENT-007\n',
      }).expect(400)
      expect(res.body.errors).toEqual([
        {
          file: 'relationships.csv',
          line: 3,
          message: 'Placing ENT-001 under ENT-007 creates a loop of superiors',
        },
      ])
      expect(await graphSnapshot()).toEqual(before)
      await api().get('/api/entities/ENT-001').expect(200, { entityId: 'ENT-001', name: 'Army HQ' })
    })

    it('rejects unknown IDs with line numbers, writing nothing', async () => {
      const before = await graphSnapshot()
      const res = await upload({
        entities: 'entityId,name\nENT-012,New Unit\n',
        relationships:
          RELATIONSHIPS_HEADER + 'ENT-012,SUBORDINATE_TO,ENT-001\nENT-404,SUBORDINATE_TO,ENT-001\n',
        entityCapabilities: 'entityId,capabilityId\nENT-001,CAP-404\n',
      }).expect(400)
      expect(res.body.errors).toEqual([
        {
          file: 'relationships.csv',
          line: 3,
          message: 'sourceEntityId ENT-404: no Entity has this ID',
        },
        {
          file: 'entity_capabilities.csv',
          line: 2,
          message: 'capabilityId CAP-404: no Capability has this ID',
        },
      ])
      expect(await graphSnapshot()).toEqual(before)
      await api().get('/api/entities/ENT-012').expect(404)
    })

    it('rejects an unknown Capability ID', async () => {
      const res = await upload({
        entityCapabilities: 'entityId,capabilityId\nENT-001,CAP-001\nENT-001,CAP-404\n',
      }).expect(400)
      expect(res.body.errors).toEqual([
        {
          file: 'entity_capabilities.csv',
          line: 3,
          message: 'capabilityId CAP-404: no Capability has this ID',
        },
      ])
      expect(await count('MATCH ()-[r:HAS_CAPABILITY]->() RETURN count(r) AS n')).toBe(15)
    })

    it('counts a move apart from rows already in place', async () => {
      const rows = sample('relationships')
        .toString()
        .replace('ENT-009,SUBORDINATE_TO,ENT-002', 'ENT-009,SUBORDINATE_TO,ENT-003')
      const res = await upload({
        relationships: rows,
        entityCapabilities: sample('entityCapabilities'),
      }).expect(200)
      expect(res.body.relationships).toEqual({ created: 0, updated: 1, unchanged: 8 })
      expect(res.body.entityCapabilities).toEqual({ created: 0, updated: 0, unchanged: 15 })
    })

    it('leaves one superior when hand-loaded data gave an Entity several', async () => {
      await runCypher(
        app,
        "MATCH (e:Entity {entityId: 'ENT-007'}), (s:Entity {entityId: 'ENT-005'}) CREATE (e)-[:SUBORDINATE_TO]->(s)"
      )
      const res = await upload({
        relationships: RELATIONSHIPS_HEADER + 'ENT-007,SUBORDINATE_TO,ENT-004\n',
      }).expect(200)
      expect(res.body.relationships).toEqual({ created: 0, updated: 1, unchanged: 0 })
      expect(await superiorOf('ENT-007')).toEqual(['ENT-004'])
    })

    it('accepts an upload that leaves a hand-loaded loop alone', async () => {
      await runCypher(
        app,
        "MATCH (e:Entity {entityId: 'ENT-001'}), (s:Entity {entityId: 'ENT-009'}) CREATE (e)-[:SUBORDINATE_TO]->(s)"
      )
      const res = await upload({ relationships: sample('relationships') }).expect(200)
      expect(res.body.relationships).toEqual({ created: 0, updated: 0, unchanged: 9 })
    })

    it('reports bad rows and unknown IDs in other files together', async () => {
      const res = await upload({
        relationships: RELATIONSHIPS_HEADER + 'ENT-002,COMMANDS,ENT-001\n',
        entityCapabilities: 'entityId,capabilityId\nENT-404,CAP-001\n',
      }).expect(400)
      expect(res.body.errors).toEqual([
        {
          file: 'relationships.csv',
          line: 2,
          message: 'relationshipType COMMANDS is not one of: SUBORDINATE_TO',
        },
        {
          file: 'entity_capabilities.csv',
          line: 2,
          message: 'entityId ENT-404: no Entity has this ID',
        },
      ])
    })

    it('never ends in a loop when an import and an API move race', async () => {
      for (let round = 0; round < 10; round++) {
        await upload({
          relationships:
            RELATIONSHIPS_HEADER +
            'ENT-002,SUBORDINATE_TO,ENT-001\nENT-003,SUBORDINATE_TO,ENT-001\n',
        }).expect(200)
        const [imported, moved] = await Promise.all([
          upload({ relationships: RELATIONSHIPS_HEADER + 'ENT-002,SUBORDINATE_TO,ENT-003\n' }),
          api().put('/api/entities/ENT-003/superior').send({ superiorId: 'ENT-002' }),
        ])
        expect([200, 400]).toContain(imported.status)
        expect([200, 409]).toContain(moved.status)
        expect(imported.status === 200 && moved.status === 200).toBe(false)
        expect(await loopCount()).toBe(0)
      }
    })
  })

  it('rejects a loop made entirely within one file', async () => {
    const res = await upload({
      entities: 'entityId,name\nENT-001,A\nENT-002,B\nENT-003,C\n',
      relationships:
        RELATIONSHIPS_HEADER +
        'ENT-001,SUBORDINATE_TO,ENT-002\nENT-002,SUBORDINATE_TO,ENT-003\nENT-003,SUBORDINATE_TO,ENT-001\n',
    }).expect(400)
    expect(res.body.errors.map((e) => e.line)).toEqual([2, 3, 4])
    expect(await count('MATCH (e:Entity) RETURN count(e) AS n')).toBe(0)
  })

  it('rejects an unknown relationship type or a second superior, writing nothing', async () => {
    const res = await upload({
      entities: sample('entities'),
      relationships:
        RELATIONSHIPS_HEADER +
        'ENT-002,COMMANDS,ENT-001\nENT-004,SUBORDINATE_TO,ENT-002\nENT-004,SUBORDINATE_TO,ENT-003\n',
    }).expect(400)
    expect(res.body.errors).toEqual([
      {
        file: 'relationships.csv',
        line: 2,
        message: 'relationshipType COMMANDS is not one of: SUBORDINATE_TO',
      },
      {
        file: 'relationships.csv',
        line: 4,
        message: 'ENT-004 is already placed under ENT-002 on line 3',
      },
    ])
    expect(await count('MATCH (e:Entity) RETURN count(e) AS n')).toBe(0)
  })

  it('imports a chain longer than one batch, checking it for loops', async () => {
    const ids = Array.from({ length: 1500 }, (_, i) => `ENT-${i + 1}`)
    const entities = `entityId,name\n${ids.map((id) => `${id},Unit ${id}`).join('\n')}\n`
    const links = ids.slice(1).map((id, i) => `${id},SUBORDINATE_TO,${ids[i]}`)
    const res = await upload({
      entities,
      relationships: `${RELATIONSHIPS_HEADER}${links.join('\n')}\n`,
    }).expect(200)
    expect(res.body.relationships).toEqual({ created: 1499, updated: 0, unchanged: 0 })
    const closing = await upload({
      relationships: `${RELATIONSHIPS_HEADER}ENT-1,SUBORDINATE_TO,ENT-1500\n`,
    }).expect(400)
    expect(closing.body.errors[0].message).toMatch(/creates a loop/)
  })

  it('accepts a relationships file with only a header, changing nothing', async () => {
    const res = await upload({ relationships: RELATIONSHIPS_HEADER }).expect(200)
    expect(res.body).toEqual({ relationships: { created: 0, updated: 0, unchanged: 0 } })
    expect(await count('MATCH (n) RETURN count(n) AS n')).toBe(0)
  })

  it('lists all four files in Swagger', async () => {
    const res = await api().get('/api/docs-json').expect(200)
    const schema =
      res.body.paths['/api/imports/csv'].post.requestBody.content['multipart/form-data'].schema
    expect(Object.keys(schema.properties)).toEqual([
      'entities',
      'capabilities',
      'relationships',
      'entityCapabilities',
    ])
  })
})
