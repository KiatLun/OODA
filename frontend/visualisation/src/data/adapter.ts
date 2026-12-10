/* The adapter: the API's answers (contract/openapi.json) → the JSON OA-4's model reads (meta, mediums, entities,
   people, comms), so the model, engine and solver work on them unchanged.
   - It puts every list in a fixed order, so the ring, the routes and the findings never depend on the order Neo4j
     returns rows in: channels by `order`; entities as the org chart, each parent followed by its children in `order`,
     and each entity's channels in legend order; people by id; traffic by its two ends and channel.
   - It accepts what Neo4j and an OGM tend to send by mistake, and says so in its warnings: Neo4j Integer objects
     ({ low, high }) or strings where numbers belong, numbers where ids belong.
   - It warns about references that lead nowhere (a person's unit, a channel, a frame's entity), which the model would
     otherwise absorb without a word, and it refuses answers of the wrong shape.
   Runs in the browser and in Node (tests and tools/check-contract.ts). */
import type { FrameDef, LevelDef, RawData } from '../core/types'

export class ContractError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ContractError'
  }
}

type Obj = Record<string, unknown>

const kindOf = (v: unknown) =>
  v === null
    ? 'null'
    : Array.isArray(v)
      ? 'an array'
      : typeof v === 'object'
        ? 'an object'
        : typeof v
export const isNeoInt = (v: unknown): v is { low: number; high: number } =>
  v !== null &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  Number.isInteger((v as Obj).low) &&
  Number.isInteger((v as Obj).high) &&
  Object.keys(v).every((k) => k === 'low' || k === 'high')
const neoIntValue = (v: { low: number; high: number }) => v.high * 4294967296 + (v.low >>> 0)
const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v)

// one sentence per kind of problem, with the count: [one, many, the rest]
const SAY: Record<string, [string, string, string]> = {
  neoint: [
    'number arrived as a Neo4j Integer object ({ low, high }) and was converted',
    'numbers arrived as Neo4j Integer objects ({ low, high }) and were converted',
    ': the API should send plain JSON numbers.',
  ],
  strnum: [
    'number arrived as a string and was converted',
    'numbers arrived as strings and were converted',
    ': the API should send plain JSON numbers.',
  ],
  numid: [
    'id arrived as a number and was turned into a string',
    'ids arrived as numbers and were turned into strings',
    ': the API should send ids as strings.',
  ],
  'noid:channels': [
    'channel without an id was left out',
    'channels without an id were left out',
    '.',
  ],
  'noid:entities': [
    'entity without an id was left out',
    'entities without an id were left out',
    '.',
  ],
  'noid:people': ['person without an id was left out', 'people without an id were left out', '.'],
  'noid:frames': [
    'example frame without an id was left out',
    'example frames without an id were left out',
    '.',
  ],
  'noorder:channels': [
    'channel has no "order": it goes after the others',
    'channels have no "order": they go after the others, in the order the API sent them',
    '.',
  ],
  'noorder:entities': [
    'entity has no "order": it goes after its siblings',
    'entities have no "order": they go after their siblings, in the order the API sent them',
    '.',
  ],
  noparent: [
    'entity has',
    'entities have',
    ' no "parentId" field: send null for the top entity only.',
  ],
  unknownparent: [
    'entity names a parent that is not in GET /entities; it is',
    'entities name a parent that is not in GET /entities; they are',
    ' placed at the top.',
  ],
  manytops: [
    'entity has',
    'entities have',
    ' parentId null: the org chart should have one top entity.',
  ],
  badchannels: ['entity has', 'entities have', ' "channelIds" that is not an array; read as none.'],
  unknownchannel: [
    'channel id (on an entity or traffic) is not in GET /channels; the page adds it as an extra channel',
    'channel ids (on entities or traffic) are not in GET /channels; the page adds them as extra channels',
    '.',
  ],
  unknownunit: [
    'person names a unit that is not in GET /entities; the page puts them',
    'people name a unit that is not in GET /entities; the page puts them',
    ' under "Unassigned".',
  ],
  unknownend: [
    'traffic row names a person or entity that is not in the data; the page skips it',
    'traffic rows name a person or entity that is not in the data; the page skips them',
    '.',
  ],
  'badrow:comms': [
    'traffic row has no sourceId, targetId or channelId; the page skips it',
    'traffic rows have no sourceId, targetId or channelId; the page skips them',
    '.',
  ],
  badcount: [
    'traffic row has no count of at least 1; it is',
    'traffic rows have no count of at least 1; each is',
    ' counted as 1 message.',
  ],
}

/** Turn the API's answers into the page's JSON. Throws a ContractError when an answer has the wrong shape altogether. */
export function toRaw(dto: unknown): { raw: RawData; warnings: string[] } {
  if (!isObj(dto)) throw new ContractError('No answers from the API to read.')
  const tally = new Map<string, number>(),
    seen = (k: string, n = 1) => tally.set(k, (tally.get(k) || 0) + n),
    warnings: string[] = []
  const num = (v: unknown) => {
    if (typeof v === 'number') return v
    if (isNeoInt(v)) {
      seen('neoint')
      return neoIntValue(v)
    }
    if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) {
      seen('strnum')
      return Number(v)
    }
    return NaN
  }
  const id = (v: unknown): string | null => {
    if (typeof v === 'string') return v === '' ? null : v
    if (typeof v === 'number' && Number.isFinite(v)) {
      seen('numid')
      return String(v)
    }
    if (isNeoInt(v)) {
      seen('numid')
      return String(neoIntValue(v))
    }
    return null
  }
  const str = (v: unknown) =>
    typeof v === 'string' ? v : typeof v === 'number' ? String(v) : undefined
  const list = (k: string): unknown[] => {
    const v = dto[k]
    if (!Array.isArray(v))
      throw new ContractError(
        `GET /${k} should answer with a JSON array, but answered with ${kindOf(v)}.`
      )
    return v
  }
  const org = dto.organisation
  if (!isObj(org))
    throw new ContractError(
      `GET /organisation should answer with a JSON object, but answered with ${kindOf(org)}.`
    )
  const chRows = list('channels'),
    entRows = list('entities'),
    pplRows = list('people'),
    comRows = list('comms'),
    frRows = list('frames')
  const ord = (n: number) => (Number.isFinite(n) ? n : Infinity) // no order: after the others, in the order sent
  const byOrd = (a: { ord: number; i: number }, b: { ord: number; i: number }) =>
    (a.ord === b.ord ? 0 : a.ord - b.ord) || a.i - b.i

  // channels, in legend order
  const chans: { i: number; ord: number; m: { id: string; name: string; range: string } }[] = []
  chRows.forEach((c, i) => {
    const cid = isObj(c) ? id(c.id) : null
    if (cid == null || !isObj(c)) {
      seen('noid:channels')
      return
    }
    const o = num(c.order)
    if (!Number.isFinite(o)) seen('noorder:channels')
    chans.push({
      i,
      ord: ord(o),
      m: { id: cid, name: str(c.name) || cid, range: str(c.description) || '' },
    })
  })
  const mediums = chans.sort(byOrd).map((x) => x.m),
    chanIds = new Set(mediums.map((m) => m.id))
  const rank = new Map(mediums.map((m, i) => [m.id, i])),
    r = (x: string) => (rank.has(x) ? rank.get(x)! : mediums.length)

  // entities, as the org chart: depth first from the top, each parent's children in their order
  type EntRow = {
    i: number
    ord: number
    id: string
    pid: string | null
    e: RawData['entities'][number]
  }
  const rows: EntRow[] = []
  entRows.forEach((e, i) => {
    const eid = isObj(e) ? id(e.id) : null
    if (eid == null || !isObj(e)) {
      seen('noid:entities')
      return
    }
    if (!('parentId' in e)) seen('noparent')
    const o = num(e.order)
    if (!Number.isFinite(o)) seen('noorder:entities')
    let chs: unknown = e.channelIds
    if (chs != null && !Array.isArray(chs)) {
      seen('badchannels')
      chs = null
    }
    // each entity's channels in legend order, once each
    const ids = [
      ...new Set(((chs as unknown[]) || []).map(id).filter((x): x is string => x != null)),
    ].sort((a, b) => r(a) - r(b) || (a < b ? -1 : a > b ? 1 : 0))
    for (const c of ids) if (!chanIds.has(c)) seen('unknownchannel')
    rows.push({
      i,
      ord: ord(o),
      id: eid,
      pid: id(e.parentId),
      e: {
        id: eid,
        name: str(e.name) || eid,
        type: str(e.type),
        parent: id(e.parentId),
        // an entity with no channels is sent without "mediums", as in the page's own files: then a group's HQ takes
        // the group's channels when it has none of its own
        short: str(e.shortName) || undefined,
        mediums: ids.length ? ids : undefined,
      },
    })
  })
  const entIds = new Set(rows.map((x) => x.id))
  const kids = new Map<string, EntRow[]>(),
    roots: EntRow[] = []
  for (const x of rows) {
    if (x.pid != null && x.pid !== x.id && entIds.has(x.pid)) {
      if (!kids.has(x.pid)) kids.set(x.pid, [])
      kids.get(x.pid)!.push(x)
    } else {
      roots.push(x)
      if (x.pid != null) seen('unknownparent')
    }
  }
  const ordered: EntRow[] = [],
    placed = new Set<EntRow>()
  const walk = (top: EntRow) => {
    const stack = [top]
    while (stack.length) {
      const x = stack.pop()!
      if (placed.has(x)) continue
      placed.add(x)
      ordered.push(x)
      const ks = (kids.get(x.id) || []).slice().sort(byOrd)
      for (let j = ks.length - 1; j >= 0; j--) if (!placed.has(ks[j])) stack.push(ks[j])
    }
  }
  roots.sort(byOrd).forEach(walk)
  for (const x of rows) if (!placed.has(x)) walk(x) // parents in a circle: kept, and the model reports them
  if (roots.filter((x) => x.pid == null).length > 1)
    seen('manytops', roots.filter((x) => x.pid == null).length)
  const entities = ordered.map((x) => x.e)

  // people, by id
  const people: RawData['people'] = []
  pplRows.forEach((p) => {
    const pid = isObj(p) ? id(p.id) : null
    if (pid == null || !isObj(p)) {
      seen('noid:people')
      return
    }
    const unit = id(p.unitId)
    if (unit == null || !entIds.has(unit)) seen('unknownunit')
    people.push({
      id: pid,
      name: str(p.name) || pid,
      unit: unit == null ? undefined : unit,
      role: str(p.role) || '',
    })
  })
  people.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const ends = new Set([...people.map((p) => p.id), ...entIds])

  // the traffic, by its two ends and channel
  const comms: RawData['comms'] = []
  comRows.forEach((c) => {
    if (!isObj(c)) {
      seen('badrow:comms')
      return
    }
    const s = id(c.sourceId),
      t = id(c.targetId),
      m = id(c.channelId),
      n = num(c.count)
    if (s == null || t == null || m == null) {
      seen('badrow:comms')
      return
    }
    if (!ends.has(s) || !ends.has(t)) seen('unknownend')
    if (!chanIds.has(m)) seen('unknownchannel')
    if (!(Number.isFinite(n) && n >= 1)) seen('badcount')
    comms.push({ source: s, target: t, medium: m, count: Number.isFinite(n) && n > 0 ? n : 1 })
  })
  const ck = (x: RawData['comms'][number]) => x.source + '\u0001' + x.target + '\u0001' + x.medium
  comms.sort((a, b) => {
    const x = ck(a),
      y = ck(b)
    return x < y ? -1 : x > y ? 1 : 0
  })

  // example frames
  const examples: FrameDef[] = []
  frRows.forEach((f) => {
    const fid = isObj(f) ? id(f.id) : null
    if (fid == null || !isObj(f)) {
      seen('noid:frames')
      return
    }
    const st = f.stages
    if (!Array.isArray(st) || st.length !== 4 || !st.every(Array.isArray)) {
      warnings.push(`Example frame "${fid}" skipped: its stages must be four lists of ids.`)
      return
    }
    const stages = (st as unknown[][]).map((a) => a.map(id).filter((x): x is string => x != null))
    const lost = stages.flat().filter((x) => !ends.has(x))
    if (lost.length)
      warnings.push(
        `Example frame "${fid}" names ${lost.length === 1 ? 'an id' : lost.length + ' ids'} not in the data (${lost.slice(0, 3).join(', ')}${lost.length > 3 ? '…' : ''}); the page leaves ${lost.length === 1 ? 'it' : 'them'} out.`
      )
    examples.push({
      id: fid,
      title: str(f.title) || fid,
      short: str(f.shortTitle) || undefined,
      note: str(f.note) || undefined,
      stages,
      loop: f.loop === true,
    })
  })

  // the organisation. The levels name the Detail levels in order, from the groups down: one the data leaves unnamed
  // keeps its place (the page names it after its formations), so the names after it stay on their own levels
  const levels = Array.isArray(org.levels)
    ? org.levels.map(
        (l): LevelDef =>
          typeof l === 'string'
            ? { name: l }
            : isObj(l)
              ? { name: str(l.name) || '', hint: str(l.hint) }
              : {}
      )
    : undefined
  const dt = isObj(org.defaultTrace)
    ? { from: id(org.defaultTrace.fromId), to: id(org.defaultTrace.toId) }
    : null
  // the types of the top-level groups the filter switches on and off (a list; one word alone is taken as a list of one)
  const gt = Array.isArray(org.groupTypes)
    ? org.groupTypes
    : str(org.groupTypes) != null
      ? [org.groupTypes]
      : []
  const groupTypes = gt.map((t) => (str(t) || '').trim()).filter(Boolean)
  const meta = {
    name: str(org.name) || 'Organisation',
    note: str(org.note) || '',
    isSample: org.isSample === true,
    levels,
    groupTypes: groupTypes.length ? groupTypes : undefined,
    demoTrace: dt && dt.from && dt.to ? { from: dt.from, to: dt.to } : undefined,
    oodaExamples: examples,
  }

  const counted = [...tally].map(([k, n]) => {
    const t = n.toLocaleString('en-GB'),
      s = SAY[k]
    return s ? `${t} ${n === 1 ? s[0] : s[1]}${s[2]}` : `${t} × ${k}`
  })
  return { raw: { meta, mediums, entities, people, comms }, warnings: [...counted, ...warnings] }
}
