/* Organisations of other shapes than the sample, made up to try the page on: flatter, deeper, ragged, with no single top
   entity, with many channels, with top-level groups of a type of their own. Each comes as the API serves it (contract/dto.ts), so the page, the mock, the CSV files
   and the contract checker can all be tried on it, as on the data of another environment. The same seed gives the
   same organisation.

   Every organisation is connected through its reporting lines, except one unit left on its own (so the Gaps lens has
   gaps to show), and has some traffic sent to a whole unit, an example frame and a pair for Trace to open with. */
import type { ChannelDto, CommsLinkDto, EntityDto, FrameDto, PersonDto } from '../contract/dto'
import type { SampleDto } from '../mock-api/sample-to-dto'

export interface LevelSpec {
  /** the type of the formations at this level; several: used in turn */
  type: string | string[]
  /** how many each formation above has */
  per: number
}
export interface Shape {
  id: string
  name: string
  /** the top entity's type; null: no single top, the first level's formations have no parent */
  top?: string | null
  /** the formations under the top, outermost first */
  levels: LevelSpec[]
  /** the units under the deepest formations */
  unit: { type: string; per: number }
  /** people in each unit */
  people: number
  channels: number
  /** what the organisation calls its levels (organisation.levels), from the groups down; none: the page names them */
  names?: string[]
  /** the types of its top-level groups (organisation.groupTypes); none: service and group */
  groupTypes?: string[]
  /** units hang at every depth too, not only under the deepest formations, and a person sits on a formation */
  ragged?: boolean
  /** what the page should make of it */
  expect: { levels: string[]; groups?: string }
}

const CHANNELS = [
  'Radio',
  'Phone',
  'Chat',
  'Email',
  'Video',
  'Data link',
  'Satellite',
  'Pager',
  'Fax',
  'Courier',
  'Intranet',
  'Messenger',
]
const ROLES = ['Lead', 'Officer', 'Analyst', 'Operator', 'Liaison']
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

export const SHAPES: Shape[] = [
  {
    id: 'flat',
    name: 'Flat Logistics',
    levels: [],
    unit: { type: 'team', per: 12 },
    people: 5,
    channels: 3,
    expect: { levels: [] },
  },
  {
    id: 'two',
    name: 'Two-Level Agency',
    levels: [{ type: 'directorate', per: 3 }],
    unit: { type: 'branch', per: 4 },
    people: 6,
    channels: 4,
    expect: { levels: ['Directorates'] },
  },
  {
    id: 'deep',
    name: 'Joint Task Force',
    top: 'joint force',
    levels: [
      { type: 'service', per: 3 },
      { type: 'command', per: 2 },
      { type: 'division', per: 2 },
      { type: 'brigade', per: 2 },
      { type: 'battalion', per: 2 },
      { type: 'company', per: 2 },
      { type: 'platoon', per: 2 },
    ],
    unit: { type: 'section', per: 2 },
    people: 3,
    channels: 6,
    expect: {
      levels: ['Commands', 'Divisions', 'Brigades', 'Battalions', 'Companies', 'Platoons'],
      groups: 'Services',
    },
  },
  {
    id: 'ragged',
    name: 'Ragged Health Board',
    levels: [
      { type: 'division', per: 3 },
      { type: ['department', 'office', 'agency'], per: 3 },
      { type: 'section', per: 2 },
      { type: 'team', per: 2 },
    ],
    unit: { type: 'desk', per: 2 },
    people: 3,
    channels: 4,
    ragged: true,
    names: ['Divisions'],
    // the second level mixes three kinds evenly: no one name fits it
    expect: { levels: ['Divisions', 'Level 2', 'Sections', 'Teams'] },
  },
  {
    id: 'roots',
    name: 'Three Commands',
    top: null,
    levels: [
      { type: 'command', per: 3 },
      { type: 'wing', per: 2 },
    ],
    unit: { type: 'squadron', per: 3 },
    people: 4,
    channels: 5,
    expect: { levels: ['Wings'], groups: 'Commands' },
  },
  {
    id: 'channels',
    name: 'Twelve-Channel Service',
    levels: [{ type: 'region', per: 4 }],
    unit: { type: 'station', per: 5 },
    people: 4,
    channels: 12,
    // a name for a level the organisation does not have is left unused
    names: ['Regions', 'Not a level'],
    expect: { levels: ['Regions'] },
  },
  {
    // top-level groups of a type of the organisation's own, which it names (in another case than the data writes it)
    id: 'typed',
    name: 'Coastal Defence Ministry',
    top: 'ministry',
    groupTypes: ['command'],
    levels: [
      { type: 'Command', per: 3 },
      { type: 'flotilla', per: 2 },
    ],
    unit: { type: 'vessel', per: 3 },
    people: 3,
    channels: 4,
    expect: { levels: ['Flotillas'], groups: 'Commands' },
  },
]
export const shape = (id: string) => {
  const s = SHAPES.find((x) => x.id === id)
  if (!s) throw new Error('no shape ' + id)
  return s
}

/** a small seeded random number generator (mulberry32) */
function rng(seed: number) {
  let a = seed | 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** the organisation of a shape, as the API answers */
export function makeOrg(s: Shape, seed = 7): SampleDto {
  const r = rng(seed),
    int = (a: number, b: number) => a + Math.floor(r() * (b - a + 1))
  const channels: ChannelDto[] = Array.from({ length: s.channels }, (_, i) => ({
    id: 'ch' + (i + 1),
    name: CHANNELS[i] || 'Channel ' + (i + 1),
    description: null,
    order: i,
  }))
  const entities: EntityDto[] = [],
    people: PersonDto[] = [],
    comms: CommsLinkDto[] = []
  const order = new Map<string, number>()
  const add = (
    id: string,
    name: string,
    type: string,
    parentId: string | null,
    channelIds: string[] = []
  ) => {
    const k = parentId ?? '',
      o = order.get(k) ?? 0
    order.set(k, o + 1)
    entities.push({ id, name, shortName: null, type, parentId, order: o, channelIds })
  }
  // each unit is set up for one to three channels, the first always among them
  const chans = () => {
    const n = int(1, Math.min(3, s.channels)),
      out = new Set(['ch1'])
    while (out.size < n) out.add('ch' + int(1, s.channels))
    return [...out]
  }
  const units: { id: string; parent: string | null; ppl: string[]; ch: string[] }[] = []
  const firstUnit = new Map<string, string>() // a formation's first unit (to link it to its parent's)
  const formations: { id: string; depth: number; parent: string | null }[] = []
  let pc = 0
  const staff = (unitId: string, n: number) =>
    Array.from({ length: n }, () => {
      const id = 'p' + String(++pc).padStart(4, '0')
      people.push({ id, name: 'Person ' + pc, role: ROLES[pc % ROLES.length], unitId })
      return id
    })
  const unit = (parent: string | null, path: string) => {
    const id = 'u' + path,
      ch = chans()
    add(id, `${cap(s.unit.type)} ${path}`, s.unit.type, parent, ch)
    units.push({ id, parent, ppl: staff(id, s.people), ch })
    return id
  }
  const top = s.top === null ? null : 'top'
  if (top) add(top, s.name, s.top || 'organisation', null)
  const grow = (parent: string | null, depth: number, path: string): string => {
    let first = ''
    if (depth === s.levels.length) {
      for (let i = 0; i < s.unit.per; i++) {
        const u = unit(parent, path + (i + 1))
        first ||= u
      }
      return first
    }
    const L = s.levels[depth]
    // a ragged organisation hangs a unit straight off every second formation of its parent, at whatever depth
    if (s.ragged && depth >= 1 && path.endsWith('b')) first = unit(parent, path + '0')
    for (let i = 0; i < L.per; i++) {
      const type = Array.isArray(L.type) ? L.type[i % L.type.length] : L.type,
        p = path + String.fromCharCode(97 + i),
        id = 'f' + p
      add(id, `${cap(type)} ${p.toUpperCase()}`, type, parent)
      formations.push({ id, depth, parent })
      const f = grow(id, depth + 1, p)
      firstUnit.set(id, f)
      first ||= f
    }
    return first
  }
  grow(top, 0, '')
  // a person on a formation: the model gives the formation an HQ for them
  const chief = s.ragged && formations.length ? staff(formations[0].id, 1)[0] : null

  const link = (a: string, b: string, ch: string) =>
    comms.push({ sourceId: a, targetId: b, channelId: ch, count: int(2, 60) })
  const lone = units[units.length - 1]
  for (const u of units)
    for (let i = 1; i < u.ppl.length; i++) link(u.ppl[i - 1], u.ppl[i], u.ch[0])
  // units under one parent talk to the next one; a formation's first unit to its parent's first unit
  const byParent = new Map<string, typeof units>()
  for (const u of units) {
    const k = u.parent ?? ''
    byParent.set(k, [...(byParent.get(k) || []), u])
  }
  for (const us of byParent.values())
    for (let i = 1; i < us.length; i++)
      if (us[i] !== lone && us[i - 1] !== lone) link(us[i - 1].ppl[0], us[i].ppl[0], us[i].ch[0])
  const unitById = new Map(units.map((u) => [u.id, u]))
  for (const f of formations) {
    const mine = unitById.get(firstUnit.get(f.id) || ''),
      up =
        f.parent && f.parent !== top
          ? unitById.get(firstUnit.get(f.parent) || '')
          : unitById.get(units[0].id)
    if (mine && up && mine !== up && mine !== lone && up !== lone)
      link(up.ppl[0], mine.ppl[0], int(0, 1) ? up.ch[0] : 'ch' + int(1, s.channels))
  }
  // top-level formations with no single top talk to each other's first units
  if (!top)
    for (let i = 1; i < formations.length; i++)
      if (formations[i].depth === 0) {
        const a = unitById.get(firstUnit.get(formations[i - 1].id) || ''),
          b = unitById.get(firstUnit.get(formations[i].id) || '')
        if (a && b) link(a.ppl[0], b.ppl[0], 'ch1')
      }
  if (chief) link(chief, units[0].ppl[0], 'ch1')
  // traffic on record only for a whole unit
  const mid = units[Math.floor(units.length / 2)]
  if (mid !== lone && units[0] !== mid)
    comms.push({
      sourceId: mid.id,
      targetId: units[0].ppl[1] || units[0].ppl[0],
      channelId: mid.ch[0],
      count: 5,
    })

  const far = units[units.length - 2] || units[0]
  const frames: FrameDto[] = [
    {
      id: 'ex-' + s.id,
      title: 'From the first unit to the far end',
      shortTitle: 'First to far',
      note: null,
      loop: false,
      stages: [
        [units[0].ppl[0]],
        [formations[0] ? formations[0].id : units[1].id],
        [mid.id],
        [far.ppl[far.ppl.length - 1]],
      ],
    },
  ]
  return {
    organisation: {
      name: s.name,
      note:
        'Made up to try the page on: a ' +
        (s.levels.length ? s.levels.length + '-level' : 'flat') +
        ' organisation',
      isSample: false,
      levels: s.names ? s.names.map((name) => ({ name, hint: null })) : null,
      groupTypes: s.groupTypes || null,
      defaultTrace: { fromId: units[0].ppl[0], toId: far.ppl[0] },
    },
    channels,
    entities,
    people,
    comms,
    frames,
  }
}
