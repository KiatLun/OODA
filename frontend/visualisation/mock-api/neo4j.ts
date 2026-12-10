/* The mock API reading Neo4j: the reference graph model (below; contract/CSV.md says how the CSV files load into it),
   read back as the contract's answers with one fixed query per route, in a read transaction. Nothing the browser sends
   reaches a query (the routes take no parameters), and Neo4j refuses any write in a read transaction. It is a working
   example for the backend, which may read its own graph its own way: it shows that this graph holds everything the
   page needs, and it can stand in for the backend until the backend is ready (npm run mock-api -- --neo4j=<bolt URI>).

     (:Organisation {name, note, isSample, defaultTraceFromId, defaultTraceToId, groupTypes})
     (:Level {level, name, hint})
     (:Channel {id, name, description, order})
     (:Entity {id, name, shortName, type, order})-[:PART_OF]->(:Entity)             as many levels as the organisation has
     (:Entity)-[:SET_UP_FOR {position}]->(:Channel)
     (:Person {id, name, role})-[:MEMBER_OF]->(:Entity)
     (:Person or :Entity)-[:COMMUNICATED_WITH {channelId, count}]->(:Person or :Entity)
     (:Frame {id, title, shortTitle, note, loop, order})-[:INCLUDES {stage, position}]->(:Person or :Entity)

   NEO4J_URI (bolt://database:7687 in the stack), NEO4J_USERNAME, NEO4J_PASSWORD and NEO4J_DATABASE (neo4j) say where. */
import neo4j from 'neo4j-driver'
import type { FrameStages } from '../contract/dto'
import { levelList } from './csv.ts'
import { Unavailable, type Route, type Source } from './sources.ts'

export interface Neo4jOptions {
  uri: string
  user?: string
  password?: string
  database?: string
}

/** one query per route, with pattern comprehensions rather than CALL or COLLECT subqueries, so they run on any Neo4j 5 */
export const READS: Record<Route, string> = {
  organisation: `
    OPTIONAL MATCH (l:Level)
    WITH collect(l { .level, .name, .hint }) AS levels
    OPTIONAL MATCH (o:Organisation)
    WITH levels, o ORDER BY o.name LIMIT 1
    RETURN o { .name, .note, .isSample, .defaultTraceFromId, .defaultTraceToId, .groupTypes } AS o, levels`,
  channels: `
    MATCH (c:Channel)
    RETURN c.id AS id, c.name AS name, c.description AS description, c.order AS order
    ORDER BY c.order, c.id`,
  entities: `
    MATCH (e:Entity)
    RETURN e.id AS id, e.name AS name, e.shortName AS shortName, e.type AS type,
           [(e)-[:PART_OF]->(p:Entity) | p.id][0] AS parentId, e.order AS order,
           [(e)-[s:SET_UP_FOR]->(c:Channel) | { at: s.position, id: c.id }] AS channels
    ORDER BY e.id`,
  people: `
    MATCH (p:Person)-[:MEMBER_OF]->(u:Entity)
    RETURN p.id AS id, p.name AS name, p.role AS role, u.id AS unitId
    ORDER BY p.id`,
  comms: `
    MATCH (s)-[c:COMMUNICATED_WITH]->(t)
    RETURN s.id AS sourceId, t.id AS targetId, c.channelId AS channelId, c.count AS count`,
  frames: `
    MATCH (f:Frame)
    RETURN f.id AS id, f.title AS title, f.shortTitle AS shortTitle, f.note AS note, coalesce(f.loop, false) AS loop,
           [(f)-[i:INCLUDES]->(x) | { stage: i.stage, at: i.position, id: x.id }] AS refs
    ORDER BY f.order, f.id`,
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- records from the driver, read field by field
type Row = Record<string, any>
const byAt = (a: Row, b: Row) => (a.at ?? 0) - (b.at ?? 0)
/** the records as the contract's answer for the route */
export function toAnswer(route: Route, rows: Row[]): unknown {
  switch (route) {
    case 'organisation': {
      const o = rows[0]?.o || {}
      return {
        name: o.name ?? '',
        note: o.note ?? null,
        isSample: !!o.isSample,
        levels: levelList(rows[0]?.levels || []),
        groupTypes: Array.isArray(o.groupTypes) && o.groupTypes.length ? o.groupTypes : null,
        defaultTrace:
          o.defaultTraceFromId && o.defaultTraceToId
            ? { fromId: o.defaultTraceFromId, toId: o.defaultTraceToId }
            : null,
      }
    }
    case 'entities':
      return rows.map(({ channels, ...e }) => ({
        ...e,
        channelIds: [...channels].sort(byAt).map((c: Row) => c.id),
      }))
    case 'frames':
      return rows.map(({ refs, ...f }) => {
        const stages: FrameStages = [[], [], [], []]
        for (const r of [...refs].sort((a: Row, b: Row) => a.stage - b.stage || byAt(a, b)))
          if (r.stage >= 1 && r.stage <= 4) stages[r.stage - 1].push(r.id)
        return { ...f, stages }
      })
    default:
      return rows
  }
}

/** Neo4j not there, or turning the backend's sign-in away: the database is not reachable, as far as the page goes */
const isDown = (e: unknown) => {
  const code = String((e as { code?: string })?.code || '')
  return (
    ['ServiceUnavailable', 'SessionExpired'].includes(code) ||
    code.startsWith('Neo.ClientError.Security.') ||
    /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ETIMEDOUT/.test(String(e))
  )
}

export function neo4jSource(
  o: Neo4jOptions,
  log: (s: string) => void = (s) => console.error(s)
): Source {
  const driver = neo4j.driver(o.uri, neo4j.auth.basic(o.user || 'neo4j', o.password || ''), {
    // plain numbers, not Neo4j Integers: the contract's numbers are small
    disableLosslessIntegers: true,
    connectionTimeout: 5_000,
    connectionAcquisitionTimeout: 10_000,
    // a database that is down is said so at once, not after 30 seconds of retries
    maxTransactionRetryTime: 2_000,
  })
  const database = o.database || 'neo4j'
  const read = async (q: string) => {
    try {
      const r = await driver.executeQuery(q, {}, { routing: neo4j.routing.READ, database })
      return r.records.map((x) => x.toObject())
    } catch (e) {
      if (isDown(e)) {
        log(`Neo4j at ${o.uri}: ${(e as Error).message}`)
        throw new Unavailable('Neo4j is not reachable')
      }
      throw e
    }
  }
  return {
    name: `Neo4j at ${o.uri}`,
    get: async (route) => toAnswer(route, await read(READS[route])),
    health: async () => {
      try {
        await read('RETURN 1 AS up')
        return true
      } catch {
        return false
      }
    },
    close: () => driver.close(),
  }
}
