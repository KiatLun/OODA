/* The organisation as CSV files: the layout the data arrives in for Neo4j's LOAD CSV (contract/CSV.md), one file per
   route with the contract's fields as columns. The mock API serves a folder of them as the API would
   (mock-api/server.ts --data), the contract checker checks one as the page will read it (--data), and `npm run csv`
   writes the sample, or an organisation of another shape, in this layout.

     organisation.csv   name, note, isSample, defaultTraceFromId, defaultTraceToId,    one row; groupTypes: the types of the
                        groupTypes                                                    top-level groups, separated by ";"
     levels.csv         level, name, hint                                             optional: names for the Detail levels,
                                                                                      1 = the first level below the
                                                                                      top-level groups (or the top)
     channels.csv       id, name, description, order
     entities.csv       id, name, shortName, type, parentId, order, channelIds       channelIds separated by ";"
     people.csv         id, name, role, unitId
     comms.csv          sourceId, targetId, channelId, count
     frames.csv         id, title, shortTitle, note, loop                             optional: example frames
     frame_stages.csv   frameId, stage, position, refId                               optional: stage 1 to 4

   UTF-8, comma-separated, one header row; a field holding a comma, a quote or a line break is put in double quotes.
   Columns may come in any order, and columns no one reads are ignored. An empty field is null. The tree may be as deep
   as the organisation is: parentId is all it takes. */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type {
  ChannelDto,
  CommsLinkDto,
  EntityDto,
  FrameDto,
  FrameStages,
  LevelDto,
  OrganisationDto,
  PersonDto,
} from '../contract/dto'
import type { SampleDto } from './sample-to-dto'

/** the files, in the order they load */
export const CSV_FILES = [
  'organisation',
  'levels',
  'channels',
  'entities',
  'people',
  'comms',
  'frames',
  'frame_stages',
] as const
const OPTIONAL = new Set(['levels', 'frames', 'frame_stages'])
const COLUMNS: Record<(typeof CSV_FILES)[number], { need: string[]; all: string[] }> = {
  organisation: {
    need: ['name'],
    all: ['name', 'note', 'isSample', 'defaultTraceFromId', 'defaultTraceToId', 'groupTypes'],
  },
  levels: { need: ['level', 'name'], all: ['level', 'name', 'hint'] },
  channels: { need: ['id', 'name'], all: ['id', 'name', 'description', 'order'] },
  entities: {
    need: ['id', 'name', 'type', 'parentId'],
    all: ['id', 'name', 'shortName', 'type', 'parentId', 'order', 'channelIds'],
  },
  people: { need: ['id', 'name', 'unitId'], all: ['id', 'name', 'role', 'unitId'] },
  comms: {
    need: ['sourceId', 'targetId', 'channelId'],
    all: ['sourceId', 'targetId', 'channelId', 'count'],
  },
  frames: { need: ['id', 'title'], all: ['id', 'title', 'shortTitle', 'note', 'loop'] },
  frame_stages: {
    need: ['frameId', 'stage', 'refId'],
    all: ['frameId', 'stage', 'position', 'refId'],
  },
}

/** RFC 4180: rows of fields. A byte-order mark is dropped, CRLF and LF both end a row, blank lines are skipped */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = [],
    f = '',
    q = false,
    i = text.charCodeAt(0) === 0xfeff ? 1 : 0,
    any = false
  const end = () => {
    row.push(f)
    if (any || row.length > 1 || f !== '') rows.push(row)
    row = []
    f = ''
    any = false
  }
  for (; i < text.length; i++) {
    const c = text[i]
    if (q) {
      if (c !== '"') f += c
      else if (text[i + 1] === '"') {
        f += '"'
        i++
      } else q = false
    } else if (c === '"' && f === '') {
      q = true
      any = true
    } else if (c === ',') {
      row.push(f)
      f = ''
      any = true
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      end()
    } else f += c
  }
  if (f !== '' || row.length || any) end()
  return rows
}
const field = (v: unknown) => {
  const s = v == null ? '' : String(v)
  return /[",\r\n]|^\s|\s$/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
}
export const toCsv = (rows: unknown[][]) =>
  rows.map((r) => r.map(field).join(',')).join('\r\n') + '\r\n'

type Row = Record<string, string>
/** a CSV file as rows keyed by its header */
function table(dir: string, name: (typeof CSV_FILES)[number]): Row[] | null {
  const path = join(dir, name + '.csv')
  if (!existsSync(path)) {
    if (OPTIONAL.has(name)) return null
    throw new Error(
      `${path}: not found. A data folder needs organisation.csv, channels.csv, entities.csv, people.csv and comms.csv.`
    )
  }
  const [head, ...rows] = parseCsv(readFileSync(path, 'utf8'))
  const cols = (head || []).map((h) => h.trim()),
    missing = COLUMNS[name].need.filter((c) => !cols.includes(c))
  if (missing.length)
    throw new Error(
      `${path}: no ${missing.join(', ')} column${missing.length > 1 ? 's' : ''} (its header row has ${cols.join(', ') || 'nothing'}).`
    )
  return rows.map((r) => Object.fromEntries(cols.map((c, i) => [c, (r[i] ?? '').trim()])))
}
const orNull = (s: string | undefined) => (s ? s : null)
/** the levels as the contract lists them, from rows numbered from 1: a number left out keeps its place, unnamed (the
 *  page then names that level after its formations). None: null */
export function levelList(
  rows: readonly { level: number; name?: string | null; hint?: string | null }[]
): LevelDto[] | null {
  if (!rows.length) return null
  const out: LevelDto[] = []
  for (const l of [...rows].sort((a, b) => a.level - b.level)) {
    if (!(l.level >= 1)) continue
    while (out.length < l.level) out.push({ name: '', hint: null })
    out[l.level - 1] = { name: l.name ?? '', hint: l.hint ?? null }
  }
  return out
}
const yes = (s: string | undefined) => /^(true|yes|1)$/i.test(s || '')
/** a field holding a list separated by ";" */
const list = (s: string | undefined) =>
  (s || '')
    .split(';')
    .map((x) => x.trim())
    .filter(Boolean)

/** a folder of CSV files, as the API answers; warnings name what had to be guessed */
export function readCsvDir(dir: string): { dto: SampleDto; warnings: string[] } {
  const warnings: string[] = []
  const int = (s: string | undefined, what: string, dflt: number) => {
    if (!s) return dflt
    const n = Number(s)
    if (Number.isInteger(n)) return n
    warnings.push(`${what}: "${s}" is not a whole number; ${dflt} used.`)
    return dflt
  }
  const org = table(dir, 'organisation')!
  if (org.length !== 1) warnings.push(`organisation.csv has ${org.length} rows; the first is used.`)
  const o = org[0] || { name: 'Organisation' }
  const lv = (table(dir, 'levels') || []).map((r) => ({
    r,
    level: int(r.level, 'levels.csv level', 0),
  }))
  for (const { r, level } of lv)
    if (level < 1) warnings.push(`levels.csv: level "${r.level}" skipped (levels count from 1).`)
  const levels = levelList(
    lv
      .filter((l) => l.level >= 1)
      .map(({ r, level }) => ({ level, name: r.name, hint: orNull(r.hint) }))
  )
  const gt = list(o.groupTypes)
  const organisation: OrganisationDto = {
    name: o.name || 'Organisation',
    note: orNull(o.note),
    isSample: yes(o.isSample),
    levels,
    groupTypes: gt.length ? gt : null,
    defaultTrace:
      o.defaultTraceFromId && o.defaultTraceToId
        ? { fromId: o.defaultTraceFromId, toId: o.defaultTraceToId }
        : null,
  }
  const channels: ChannelDto[] = table(dir, 'channels')!.map((r, i) => ({
    id: r.id,
    name: r.name,
    description: orNull(r.description),
    order: int(r.order, `channels.csv ${r.id} order`, i),
  }))
  const seen = new Map<string, number>()
  const entities: EntityDto[] = table(dir, 'entities')!.map((r) => {
    const p = orNull(r.parentId),
      k = p ?? '',
      n = seen.get(k) ?? 0
    seen.set(k, n + 1)
    return {
      id: r.id,
      name: r.name,
      shortName: orNull(r.shortName),
      type: r.type || 'team',
      parentId: p,
      order: int(r.order, `entities.csv ${r.id} order`, n),
      channelIds: list(r.channelIds),
    }
  })
  const people: PersonDto[] = table(dir, 'people')!.map((r) => ({
    id: r.id,
    name: r.name,
    role: orNull(r.role),
    unitId: r.unitId,
  }))
  const comms: CommsLinkDto[] = table(dir, 'comms')!.map((r) => ({
    sourceId: r.sourceId,
    targetId: r.targetId,
    channelId: r.channelId,
    count: int(r.count, `comms.csv ${r.sourceId}–${r.targetId} count`, 1),
  }))
  const fr = table(dir, 'frames') || [],
    st = table(dir, 'frame_stages') || []
  const frames: FrameDto[] = fr.map((r) => {
    const stages: FrameStages = [[], [], [], []]
    const mine = st
      .filter((s) => s.frameId === r.id)
      .map((s) => ({
        s,
        k: int(s.stage, `frame_stages.csv ${s.frameId} stage`, 0),
        at: int(s.position, `frame_stages.csv ${s.frameId} position`, 0),
      }))
    for (const { s, k } of mine)
      if (k < 1 || k > 4)
        warnings.push(
          `frame_stages.csv: ${s.frameId} stage "${s.stage}" skipped (stages are 1 to 4).`
        )
    for (const { s, k } of mine
      .filter((x) => x.k >= 1 && x.k <= 4)
      .sort((a, b) => a.k - b.k || a.at - b.at))
      stages[k - 1].push(s.refId)
    return {
      id: r.id,
      title: r.title,
      shortTitle: orNull(r.shortTitle),
      note: orNull(r.note),
      stages,
      loop: yes(r.loop),
    }
  })
  return { dto: { organisation, channels, entities, people, comms, frames }, warnings }
}

/** an organisation (the API's answers) as a folder of CSV files; returns the files written */
export function writeCsvDir(dir: string, d: SampleDto): string[] {
  mkdirSync(dir, { recursive: true })
  const o = d.organisation,
    out: [string, unknown[][]][] = [
      [
        'organisation',
        [
          COLUMNS.organisation.all,
          [
            o.name,
            o.note,
            !!o.isSample,
            o.defaultTrace?.fromId,
            o.defaultTrace?.toId,
            (o.groupTypes || []).join(';'),
          ],
        ],
      ],
      [
        'channels',
        [COLUMNS.channels.all, ...d.channels.map((c) => [c.id, c.name, c.description, c.order])],
      ],
      [
        'entities',
        [
          COLUMNS.entities.all,
          ...d.entities.map((e) => [
            e.id,
            e.name,
            e.shortName,
            e.type,
            e.parentId,
            e.order,
            e.channelIds.join(';'),
          ]),
        ],
      ],
      ['people', [COLUMNS.people.all, ...d.people.map((p) => [p.id, p.name, p.role, p.unitId])]],
      [
        'comms',
        [COLUMNS.comms.all, ...d.comms.map((c) => [c.sourceId, c.targetId, c.channelId, c.count])],
      ],
    ]
  if (o.levels && o.levels.length)
    out.splice(1, 0, [
      'levels',
      [COLUMNS.levels.all, ...o.levels.map((l, i) => [i + 1, l.name, l.hint])],
    ])
  if (d.frames.length) {
    out.push([
      'frames',
      [COLUMNS.frames.all, ...d.frames.map((f) => [f.id, f.title, f.shortTitle, f.note, !!f.loop])],
    ])
    out.push([
      'frame_stages',
      [
        COLUMNS.frame_stages.all,
        ...d.frames.flatMap((f) =>
          f.stages.flatMap((ids, k) => ids.map((id, at) => [f.id, k + 1, at, id]))
        ),
      ],
    ])
  }
  // an optional file this organisation has none of goes, so that one written before for another does not stay behind
  for (const name of OPTIONAL)
    if (!out.some(([n]) => n === name)) rmSync(join(dir, name + '.csv'), { force: true })
  return out.map(([name, rows]) => {
    const p = join(dir, name + '.csv')
    writeFileSync(p, toCsv(rows))
    return p
  })
}
