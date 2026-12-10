/* The checks behind `npm run check:contract` (tools/check-contract.ts): an API checked against the contract the way
   the page will use it. Kept apart from the command line (tools/check-args.ts).
   For each route of contract/openapi.json:
   - it answers 200 with JSON of the right shape, numbers as plain numbers (no Neo4j Integer objects);
   - ids are unique, and every reference leads somewhere: parents, units, channels, the two ends of the traffic, the
     people and entities of the example frames;
   - siblings have distinct orders, so the org chart's order never depends on the order rows arrive in;
   - the page's own adapter and model read the answers without a warning.
   With an origin: the API's CORS answers for a page served from there, the preflight a bearer token brings included.
   With the sample: the answers compared with the bundled sample, row by row, and the example frames' verdicts, findings
   and routes as the page works them out. A backend loaded with the sample should match it exactly.
   Every request is a GET (and, for CORS, the OPTIONS a browser would send first): the checker never writes. */
import { readFileSync } from 'node:fs'
import {
  computeFrame,
  findings,
  personCuts,
  stressCandidates,
  stressOne,
  verdict,
} from '../src/core/engine'
import { findGroups, groupNoun, groupsAdvice, levelDefsOf } from '../src/app/levels'
import { buildModel } from '../src/core/model'
import type { Model, RawData } from '../src/core/types'
import { isNeoInt, toRaw } from '../src/data/adapter'
import { headersFor, join, ROUTES } from '../src/data/api'
import type { FrameDto } from '../contract/dto'
import { loadSample, sampleToDto } from '../mock-api/sample-to-dto'

/** the part of OpenAPI 3.0's schema objects the contract uses */
export interface Schema {
  $ref?: string
  type?: string
  nullable?: boolean
  enum?: unknown[]
  allOf?: Schema[]
  oneOf?: Schema[]
  anyOf?: Schema[]
  required?: string[]
  properties?: Record<string, Schema>
  items?: Schema
  minItems?: number
  maxItems?: number
  minLength?: number
  minimum?: number
}
interface Spec {
  paths: Record<
    string,
    { get: { responses: Record<string, { content?: Record<string, { schema: Schema }> }> } }
  >
  components: { schemas: Record<string, Schema> }
}
export const SPEC: Spec = JSON.parse(
  readFileSync(new URL('../contract/openapi.json', import.meta.url), 'utf8')
)

export interface CheckOptions {
  /** where the API's routes start, e.g. http://localhost:8080/api/v1 */
  base: string
  /** what is checked, when that is not the API at base (a folder of CSV files behind the mock) */
  what?: string
  /** compare the answers with the bundled sample */
  sample?: boolean
  /** a bearer token, for an API behind an Auth guard */
  token?: string | null
  /** any other headers, such as a session cookie */
  headers?: Record<string, string>
  /** the origin the page is served from, when it is not the API's own: the API's CORS answers for it are checked */
  origin?: string | null
  /** with origin: the page sends cookies to the API (config.js credentials: "include") */
  credentials?: boolean
  /** how long to wait for each answer; 30 s when not given */
  timeoutMs?: number
  /** each line of the report, as it is written */
  log?: (line: string) => void
}
export interface CheckResult {
  failed: number
  warned: number
  lines: string[]
}

type Obj = Record<string, unknown>
type Row = Obj & { id?: unknown }
interface Answer {
  url: string
  status: number
  ms: number
  bytes: number
  json: boolean
  body: unknown
  type: string
  headers: Headers
}
interface Unreached {
  url: string
  error: string
  ms: number
}

const fmt = (n: number) => n.toLocaleString('en-GB')
const size = (n: number) =>
  n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : n > 1e3 ? Math.round(n / 1e3) + ' kB' : n + ' B'
const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v)

/* ---------- the shapes: a validator for the part of OpenAPI 3.0 the contract uses ---------- */
const ref = (s: Schema | undefined): Schema => {
  let x = s
  while (x?.$ref)
    x = x.$ref
      .replace(/^#\//, '')
      .split('/')
      .reduce((o: unknown, k) => (o as Obj)[k], SPEC as unknown) as Schema
  return x || {}
}
const what = (v: unknown) =>
  isNeoInt(v)
    ? 'a Neo4j Integer ({ low, high })'
    : v === null
      ? 'null'
      : Array.isArray(v)
        ? 'an array'
        : typeof v === 'string'
          ? JSON.stringify(v.length > 30 ? v.slice(0, 30) + '…' : v)
          : typeof v === 'object'
            ? 'an object'
            : String(v)

/** Every way v departs from the schema, one sentence each, with where: "/comms[3].count should be a whole number, not …" */
export function shape(schema: Schema, v: unknown, at: string, errs: string[]): void {
  const s = ref(schema)
  if (v === null) {
    if (!s.nullable) errs.push(`${at} is null`)
    return
  }
  if (s.allOf) {
    for (const x of s.allOf) shape(x, v, at, errs)
    return
  }
  const alts = s.oneOf || s.anyOf
  if (alts) {
    if (
      !alts.some((x) => {
        const e: string[] = []
        shape(x, v, at, e)
        return !e.length
      })
    )
      errs.push(`${at} matches none of its allowed shapes`)
    return
  }
  const t = s.type
  if (t === 'object' && !isObj(v)) {
    errs.push(`${at} should be an object, not ${what(v)}`)
    return
  }
  if (t === 'array' && !Array.isArray(v)) {
    errs.push(`${at} should be an array, not ${what(v)}`)
    return
  }
  if (t === 'string' && typeof v !== 'string') {
    errs.push(`${at} should be a string, not ${what(v)}`)
    return
  }
  if (t === 'integer' && !Number.isInteger(v)) {
    errs.push(`${at} should be a whole number, not ${what(v)}`)
    return
  }
  if (t === 'number' && typeof v !== 'number') {
    errs.push(`${at} should be a number, not ${what(v)}`)
    return
  }
  if (t === 'boolean' && typeof v !== 'boolean') {
    errs.push(`${at} should be true or false, not ${what(v)}`)
    return
  }
  if (s.enum && !s.enum.includes(v))
    errs.push(`${at} should be one of ${s.enum.join(', ')}, not ${what(v)}`)
  if (typeof v === 'string' && s.minLength && v.length < s.minLength) errs.push(`${at} is empty`)
  if (typeof v === 'number' && s.minimum != null && v < s.minimum)
    errs.push(`${at} should be at least ${s.minimum}, not ${v}`)
  if (t === 'object' && isObj(v)) {
    for (const k of s.required || []) if (v[k] === undefined) errs.push(`${at}.${k} is missing`)
    for (const [k, ps] of Object.entries(s.properties || {}))
      if (v[k] !== undefined) shape(ps, v[k], `${at}.${k}`, errs)
  }
  if (t === 'array' && Array.isArray(v)) {
    if (s.minItems != null && v.length < s.minItems)
      errs.push(`${at} should have at least ${s.minItems} items, not ${v.length}`)
    if (s.maxItems != null && v.length > s.maxItems)
      errs.push(`${at} should have at most ${s.maxItems} items, not ${v.length}`)
    const items = s.items
    if (items) v.forEach((x, i) => shape(items, x, `${at}[${i}]`, errs))
  }
}
/** the same problem on many rows is one problem: "/comms[].count should be a whole number… (236 rows, first: /comms[0].count)" */
export function grouped(errs: string[]): string[] {
  const g = new Map<string, { first: string; n: number }>()
  for (const e of errs) {
    const k = e.replace(/\[\d+\]/g, '[]').replace(/, not .*$/, ', not …'),
      x = g.get(k) || { first: e, n: 0 }
    x.n++
    g.set(k, x)
  }
  return [...g.values()].map((x) =>
    x.n > 1
      ? `${x.first.replace(/\[\d+\]/g, '[]')} (${fmt(x.n)} rows, first: ${x.first.split(' ')[0]})`
      : x.first
  )
}

/** the database's state in a /health answer: the contract's { database }, or a @nestjs/terminus indicator named neo4j, database or db */
export function dbState(body: unknown): string | null {
  if (!isObj(body)) return null
  if (typeof body.database === 'string') return body.database
  for (const part of [body.info, body.error, body.details]) {
    if (!isObj(part)) continue
    for (const k of ['neo4j', 'database', 'db']) {
      const ind = part[k]
      if (isObj(ind) && typeof ind.status === 'string') return ind.status
    }
  }
  return null
}
const said = (body: unknown) => {
  const m = isObj(body) ? body.message : undefined
  const t = Array.isArray(m) ? m.join('; ') : typeof m === 'string' ? m : ''
  return t ? ': ' + t : ''
}
const listOf = (h: string | null) =>
  (h || '')
    .split(',')
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean)

export async function checkContract(o: CheckOptions): Promise<CheckResult> {
  const lines: string[] = [],
    timeoutMs = o.timeoutMs || 30000,
    origin = (o.origin || '').replace(/\/+$/, '')
  let failed = 0,
    warned = 0
  const line = (s = '') => {
    lines.push(s)
    o.log?.(s)
  }
  const ok = (s: string) => line('  ok    ' + s)
  const bad = (s: string) => {
    failed++
    line('  FAIL  ' + s)
  }
  const warn = (s: string) => {
    warned++
    line('  warn  ' + s)
  }
  const extra = o.headers || {},
    hasCookie = Object.keys(extra).some((k) => k.toLowerCase() === 'cookie')
  const reqHeaders: Record<string, string> = {
    ...headersFor({ token: o.token }),
    ...extra,
    ...(origin ? { Origin: origin } : {}),
  }

  async function call(route: string): Promise<Answer | Unreached> {
    const url = join(o.base, route),
      t0 = Date.now()
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: reqHeaders,
        signal: AbortSignal.timeout(timeoutMs),
      })
      const text = await res.text()
      let body: unknown = null,
        json = true
      try {
        body = JSON.parse(text)
      } catch {
        json = false
      }
      return {
        url,
        status: res.status,
        ms: Date.now() - t0,
        bytes: Buffer.byteLength(text),
        json,
        body,
        type: res.headers.get('content-type') || '',
        headers: res.headers,
      }
    } catch (e) {
      const err = e as Error & { cause?: { code?: string } }
      return {
        url,
        error:
          err.name === 'TimeoutError'
            ? `no answer within ${Math.round(timeoutMs / 1000)} s`
            : err.cause?.code || err.message,
        ms: Date.now() - t0,
      }
    }
  }

  /* ---------- the routes ---------- */
  const answers: Obj = {},
    cors: string[] = []
  let turnedAway = 0,
    apiLike = false,
    dataOk = 0
  const corsOf = (route: string, r: Answer) => {
    const acao = r.headers.get('access-control-allow-origin'),
      acac = r.headers.get('access-control-allow-credentials')
    if (!acao) cors.push(`GET /${route}: no Access-Control-Allow-Origin`)
    else if (acao !== '*' && acao !== origin)
      cors.push(`GET /${route}: Access-Control-Allow-Origin is ${acao}, not ${origin}`)
    else if (o.credentials && acao === '*')
      cors.push(
        `GET /${route}: Access-Control-Allow-Origin is *, which browsers refuse when cookies are sent`
      )
    else if (o.credentials && acac !== 'true')
      cors.push(
        `GET /${route}: no Access-Control-Allow-Credentials: true, so the browser keeps the answer from a page that sends cookies`
      )
  }
  line(
    `Checking ${o.what || o.base} against contract/openapi.json${o.token ? ', with a bearer token' : ''}${Object.keys(extra).length ? ', sending ' + Object.keys(extra).join(', ') : ''}`
  )
  line()
  for (const [p, item] of Object.entries(SPEC.paths)) {
    const route = p.replace(/^\//, ''),
      r = await call(route),
      tag = `GET ${p}`.padEnd(20)
    if ('error' in r) {
      bad(`${tag} could not be reached: ${r.error}`)
      continue
    }
    const head = `${tag} ${r.status}  ${String(r.ms).padStart(5)} ms  ${size(r.bytes).padStart(7)}`
    if (origin) corsOf(route, r)
    if (route === 'health') {
      const db = r.json ? dbState(r.body) : null,
        st = isObj(r.body) ? r.body.status : undefined
      apiLike = r.json && (st === 'ok' || st === 'error')
      if (r.status === 200 && st === 'ok') ok(`${head}  up${db ? ', database ' + db : ''}`)
      else if (r.status === 503)
        bad(`${head}  the API says Neo4j is down: ${JSON.stringify(r.body)}`)
      else
        warn(
          `${head}  /health is recommended, to tell an API that is down from a database that is down (${r.json ? JSON.stringify(r.body) : 'not JSON'})`
        )
      continue
    }
    if (r.status === 401 || r.status === 403) {
      turnedAway++
      bad(`${head}  turned away${said(r.body)}`)
      continue
    }
    if (r.status !== 200) {
      bad(`${head}  should answer 200${r.json ? said(r.body) : ''}`)
      continue
    }
    if (!r.json) {
      bad(`${head}  did not answer with JSON (${r.type || 'no content type'})`)
      continue
    }
    dataOk++
    if (!/application\/json/.test(r.type))
      warn(`${head}  sends Content-Type "${r.type}", not application/json`)
    const errs: string[] = []
    shape(item.get.responses['200'].content!['application/json'].schema, r.body, '/' + route, errs)
    if (errs.length) {
      bad(`${head}  ${fmt(errs.length)} problems with its shape:`)
      for (const e of grouped(errs).slice(0, 12)) line('          - ' + e)
    } else ok(`${head}${Array.isArray(r.body) ? '  ' + fmt(r.body.length) + ' rows' : ''}`)
    answers[route] = r.body
  }
  if (turnedAway) {
    line(
      o.token || hasCookie
        ? '          The API turned the credentials given away: check the token or cookie, and that the account may read the graph.'
        : '          The API wants a signed-in caller: pass --token <token> (or OA_API_TOKEN), or --header "Cookie: <session cookie>".'
    )
  }
  if (!apiLike && !dataOk) {
    line()
    line(
      `  Nothing at ${o.base} answers like the API. Check the base URL (the contract has /api/v1: app.setGlobalPrefix('api') with`
    )
    line(
      '  URI versioning, version 1), and that the API listens on that port, not another program (Grafana also uses 3000).'
    )
  }

  /* ---------- CORS, when the page is served from another origin ---------- */
  if (origin) {
    line()
    line(`CORS, for a page served from ${origin}${o.credentials ? ' that sends cookies' : ''}`)
    if (cors.length) {
      bad(`${cors.length} route${cors.length === 1 ? '' : 's'} could not be read from there:`)
      for (const c of cors.slice(0, 7)) line('          - ' + c)
      line(
        `          In main.ts: app.enableCors({ origin: '${origin}'${o.credentials ? ', credentials: true' : ''} })`
      )
    } else ok(`every route lets ${origin} read it${o.credentials ? ', cookies included' : ''}`)
    // a bearer token makes each GET a request the browser asks about first, with OPTIONS
    if (o.token) {
      const url = join(o.base, ROUTES.organisation)
      try {
        const res = await fetch(url, {
          method: 'OPTIONS',
          headers: {
            Origin: origin,
            'Access-Control-Request-Method': 'GET',
            'Access-Control-Request-Headers': 'authorization',
          },
          signal: AbortSignal.timeout(timeoutMs),
        })
        const acao = res.headers.get('access-control-allow-origin'),
          ah = listOf(res.headers.get('access-control-allow-headers')),
          am = listOf(res.headers.get('access-control-allow-methods'))
        const probs: string[] = []
        if (!res.ok) probs.push(`it answered ${res.status}`)
        if (!acao || (acao !== '*' && acao !== origin))
          probs.push(`Access-Control-Allow-Origin is ${acao || 'missing'}`)
        if (!ah.includes('authorization'))
          probs.push(
            `Access-Control-Allow-Headers should name Authorization (${ah.length ? 'it has ' + ah.join(', ') + '; * does not cover Authorization' : 'it is missing'})`
          )
        if (am.length && !am.some((m) => m === 'get' || m === '*'))
          probs.push(`Access-Control-Allow-Methods leaves out GET (${am.join(', ')})`)
        if (probs.length)
          bad(
            `OPTIONS /${ROUTES.organisation}, the preflight a bearer token brings: ${probs.join('; ')}`
          )
        else ok(`OPTIONS /${ROUTES.organisation}: the preflight a bearer token brings is allowed`)
      } catch (e) {
        bad(`OPTIONS /${ROUTES.organisation} could not be reached: ${(e as Error).message}`)
      }
    }
  }

  /* ---------- what the page needs beyond the shapes ---------- */
  let built: { raw: RawData; M: Model } | null = null
  const need = Object.keys(ROUTES)
  if (need.every((k) => k in answers)) {
    built = checkIntegrity()
    if (o.sample) compareWithSample()
  } else {
    line()
    line('(The other checks need every route to answer with the right shape first.)')
  }

  function checkIntegrity(): { raw: RawData; M: Model } | null {
    line()
    line('What the page needs beyond the shapes')
    let clean = true
    const rows = (k: string) => (Array.isArray(answers[k]) ? (answers[k] as Row[]) : null)
    for (const k of ['channels', 'entities', 'people', 'frames']) {
      const list = rows(k)
      if (!list) continue
      const seen = new Set<unknown>(),
        twice = new Set<unknown>()
      for (const r of list) {
        const id = r?.id
        if (seen.has(id)) twice.add(id)
        seen.add(id)
      }
      if (twice.size) {
        clean = false
        bad(`/${k}: ${twice.size} ids appear more than once (${[...twice].slice(0, 3).join(', ')})`)
      }
    }
    const ents = rows('entities'),
      people = rows('people'),
      chans = rows('channels')
    if (ents && people) {
      const ids = new Set(ents.map((e) => e?.id)),
        both = people.filter((p) => p && ids.has(p.id))
      if (both.length) {
        clean = false
        bad(
          `${both.length} people share an id with an entity (${both
            .slice(0, 3)
            .map((p) => p.id)
            .join(', ')}): traffic and frames could not tell them apart`
        )
      }
      const under = new Map<string, Map<number, number>>()
      for (const e of ents) {
        if (!e || !Number.isInteger(e.order)) continue // a missing or malformed order is reported with the shapes
        const k = e.parentId == null ? '(top)' : String(e.parentId),
          m = under.get(k) || new Map<number, number>(),
          n = e.order as number
        m.set(n, (m.get(n) || 0) + 1)
        under.set(k, m)
      }
      const ties = [...under].filter(([, m]) => [...m.values()].some((n) => n > 1)).map(([k]) => k)
      if (ties.length) {
        clean = false
        bad(
          `siblings share an "order" under ${ties.length} parents (${ties.slice(0, 3).join(', ')}): each entity's order should be its own place among its siblings`
        )
      }
    }
    if (chans) {
      const ord = chans.map((c) => c?.order).filter((n) => Number.isInteger(n))
      if (new Set(ord).size !== ord.length) {
        clean = false
        bad('/channels: two channels share an "order"')
      }
    }
    let raw: RawData, M: Model
    try {
      const got = toRaw(answers)
      raw = got.raw
      for (const w of got.warnings) {
        clean = false
        bad("the page's adapter: " + w)
      }
    } catch (e) {
      bad("the page's adapter refused the answers: " + (e as Error).message)
      return null
    }
    try {
      M = buildModel(raw)
      for (const w of M.warn) {
        clean = false
        bad("the page's model: " + w)
      }
    } catch (e) {
      bad("the page's model could not be built: " + (e as Error).message)
      return null
    }
    if (clean)
      ok(
        'ids are unique, every reference leads somewhere, siblings have their own order, and the page reads it all without a warning'
      )
    const units = M.units.filter((u) => u.people.length).length
    ok(
      `the page sees ${fmt(M.people.size)} people in ${units} units, ${fmt(M.links.length)} links on ${M.mediums.length} channels, and ${raw.meta?.oodaExamples?.length ?? 0} example frames`
    )
    const groups = findGroups(M),
      lv = levelDefsOf(M.ents.values(), groups.length ? groups[0].depth : 0, raw.meta?.levels || [])
    ok(
      `its Detail levels: ${[...lv.map((l) => l.name), 'Units', 'People'].join(', ')}${groups.length ? `, below its ${groups.length} ${groupNoun(groups).many} (the filter)` : ''}`
    )
    // no filter, when the data names group types its top does not have (a FAIL: the page warns about it too), or when
    // the top has formations the filter could switch if their type were named (a hint)
    const adv = groupsAdvice(M)
    if (adv) (adv.warn ? bad : warn)(adv.text)
    return { raw, M }
  }

  function compareWithSample() {
    line()
    line('Compared with the bundled sample')
    const sample = loadSample(),
      want = sampleToDto(sample)
    const blank = (v: unknown) => v === undefined || v === null || v === ''
    const same = (x: unknown, y: unknown) =>
      (blank(x) && blank(y)) || JSON.stringify(x) === JSON.stringify(y)
    // numbers as the page reads them, so that a Neo4j Integer (reported with the shapes) does not show again as a difference
    const plain = (v: unknown) => (isNeoInt(v) ? v.high * 4294967296 + (v.low >>> 0) : v)
    const norm = (f: string, v: unknown) =>
      f === 'channelIds' && Array.isArray(v) ? [...v].sort() : f === 'loop' ? v === true : plain(v)
    const fields = {
      channels: ['name', 'description', 'order'],
      entities: ['name', 'shortName', 'type', 'parentId', 'order', 'channelIds'],
      people: ['name', 'role', 'unitId'],
      frames: ['title', 'shortTitle', 'note', 'stages', 'loop'],
    } as const
    for (const [k, names] of Object.entries(fields) as [keyof typeof fields, readonly string[]][]) {
      const got = answers[k]
      if (!Array.isArray(got)) continue
      const W = new Map((want[k] as unknown as Row[]).map((r) => [r.id, r])),
        G = new Map((got as Row[]).map((r) => [r?.id, r]))
      const missing = [...W.keys()].filter((id) => !G.has(id)),
        extraIds = [...G.keys()].filter((id) => !W.has(id)),
        diffs: string[] = []
      for (const [id, w] of W) {
        const g = G.get(id)
        if (g)
          for (const f of names)
            if (!same(norm(f, g[f]), norm(f, w[f])))
              diffs.push(
                `${id}: ${f} is ${JSON.stringify(g[f])}, the sample has ${JSON.stringify(w[f])}`
              )
      }
      if (!missing.length && !extraIds.length && !diffs.length)
        ok(`/${k}: all ${W.size} the same as the sample`)
      else {
        bad(
          `/${k}: ${missing.length} missing, ${extraIds.length} not in the sample, ${diffs.length} fields differ`
        )
        for (const s of [
          ...missing.slice(0, 3).map((id) => 'missing: ' + id),
          ...extraIds.slice(0, 3).map((id) => 'not in the sample: ' + id),
          ...diffs.slice(0, 6),
        ])
          line('          - ' + s)
      }
    }
    // the traffic, as the page reads it: messages per pair and channel, whichever way round the rows name the pair
    if (Array.isArray(answers.comms)) {
      const tally = (rs: Row[]) => {
        const m = new Map<string, number>()
        for (const c of rs) {
          if (!c) continue
          const [x, y] = [String(c.sourceId), String(c.targetId)].sort(),
            k = x + ' ~ ' + y + ' on ' + c.channelId
          m.set(k, (m.get(k) || 0) + Number(plain(c.count)))
        }
        return m
      }
      const W = tally(want.comms as unknown as Row[]),
        G = tally(answers.comms as Row[]),
        off: string[] = []
      for (const k of new Set([...W.keys(), ...G.keys()]))
        if (W.get(k) !== G.get(k))
          off.push(`${k}: ${G.get(k) || 0} messages, the sample has ${W.get(k) || 0}`)
      if (!off.length)
        ok(`/comms: the same ${fmt(W.size)} pairs and channels as the sample, with the same counts`)
      else {
        bad(`/comms: ${off.length} pairs and channels differ from the sample`)
        for (const s of off.slice(0, 6)) line('          - ' + s)
      }
    }
    const org = isObj(answers.organisation) ? answers.organisation : {},
      levels = (v: unknown) => (Array.isArray(v) ? v.map((l) => (isObj(l) ? l.name : l)) : [])
    const wantLevels = want.organisation.levels?.map((l) => l.name) || []
    if (org.name === want.organisation.name && levels(org.levels).join() === wantLevels.join())
      ok('/organisation: the same name and detail levels as the sample')
    else
      bad(
        `/organisation: "${org.name}" with levels ${JSON.stringify(levels(org.levels))}; the sample has "${want.organisation.name}" with ${JSON.stringify(wantLevels)}`
      )
    // the sample names its group types, so an API that drops the field shows here, before an organisation that needs it
    const gts = (v: unknown) => (Array.isArray(v) ? v.map(String) : []),
      wantGts = want.organisation.groupTypes || []
    if (gts(org.groupTypes).join() === wantGts.join())
      ok(`/organisation: the same groupTypes as the sample (${wantGts.join(', ') || 'none'})`)
    else
      bad(
        `/organisation: groupTypes ${JSON.stringify(org.groupTypes ?? null)}; the sample has ${JSON.stringify(wantGts)}. Pass the organisation's groupTypes through: another organisation's filter may depend on it`
      )
    if (org.isSample !== true)
      warn(
        '/organisation: isSample is not true, so the header will not say the people and traffic are fictional'
      )
    // what the page will say about each example frame, worked out on the answers and on the sample itself
    if (!built) return
    const mine = built.M,
      theirs = buildModel(sample)
    const sayOf = (M: Model, f: FrameDto) => {
      const R = computeFrame(
        M,
        { stages: f.stages, loop: !!f.loop },
        { avoid: new Set(), out: new Set() }
      )
      const stress = stressCandidates(R).map((c) => stressOne(R, c)),
        cuts = personCuts(R)
      return {
        verdict: verdict(R, stress).head,
        findings: findings(R, stress, cuts).map((x) => x.title),
        routes: R.routes.map((r) => `${r.s.x.id}>${r.t.x.id}:${r.same ? 'same' : r.hops}`),
      }
    }
    for (const f of want.frames) {
      const g = sayOf(mine, f),
        w = sayOf(theirs, f)
      if (JSON.stringify(g) === JSON.stringify(w))
        ok(
          `example "${f.id}": the same verdict, findings and routes as on the sample (${w.verdict})`
        )
      else
        bad(
          `example "${f.id}": the page would say ${g.verdict} with ${g.findings.length} findings; on the sample it says ${w.verdict} with ${w.findings.length}`
        )
    }
  }

  line()
  line(
    failed
      ? `${failed} problem${failed === 1 ? '' : 's'}${warned ? `, ${warned} warning${warned === 1 ? '' : 's'}` : ''}: the page needs these put right.`
      : `Every check passed${warned ? ` (${warned} warning${warned === 1 ? '' : 's'})` : ''}: the page can use this API.`
  )
  return { failed, warned, lines }
}
