/* OA-4 · engine (OA-3's)
   Routes information round a DADR frame (Detect → Assess → Decide → Respond, the public-health counterpart of an
   OODA loop) and works out what the routes mean.
   - A route is the fastest observed chain of person-to-person links (OA-2's Dijkstra: each hop costs 1 plus a small
     penalty for weak links, so hop count wins and busier links break ties).
   - Stage to stage (OA-2's rule): every entity gets the route to the nearest entity in the next stage, and every entity
     in the next stage that no route reached gets the route from its nearest entity in this stage.
   - What-if: channels (the data's mediums; "bands" in the code) taken away, and entities (units, groups or people)
     made unavailable ("out" in the code).
   - Analysis: threads (detection to response), single points of failure, channel dependencies, off-plan links,
     shortcuts, and a stress test of the whole frame against losing each channel and each unit on the way.
   Runs in the browser and in Node (tests). */
import { Heap, andList, bandsOf, cap, other, pairKey, peopleOf, pluralN, shortName } from './model'
import type { Entity, Link, Model, Person, Ref } from './types'

export const STAGES = ['Detect', 'Assess', 'Decide', 'Respond'] as const
export const transPairs = (loop?: boolean) => {
  const p: [number, number][] = [
    [0, 1],
    [1, 2],
    [2, 3],
  ]
  if (loop) p.push([3, 0])
  return p
}

/* ---------- types ---------- */
export interface Step {
  p: Person
  L: Link | null
  Ls?: Link[]
}
export interface Path {
  steps: Step[]
  hops: number
  offPlan: number
  sig: string
}
export interface DijkstraOpt {
  avoid?: Set<number>
  drop?: Set<Person> | null
  sanctioned?: boolean
  pen?: Map<string, number> | null
}
/** an entity of the frame, as the routes see it */
export interface EndInfo {
  id: string
  k: number
  x: Ref
  all: Person[]
  people: Person[]
  ps: Set<Person>
  out: boolean
  none: boolean
  spec: number
}
/** a place a route passes: a card of the frame, or a unit on the way ("u:" + its id) */
export interface RouteNode {
  id: string
  card: boolean
  ghost: boolean
  stage: number | null | undefined
  ent: Ref | null
  idx: number[]
  people: Person[]
  box?: boolean
}
export interface RouteSeg {
  a: string
  b: string
  A: RouteNode
  B: RouteNode
  bands: number[]
  count: number
  offPlan: boolean
  from: Person
  to: Person
  step: number
}
export interface FrameRoute {
  key: string
  ti: number
  a: number
  b: number
  s: EndInfo
  t: EndInfo
  r: Path | null
  same: boolean
  pass: 'to' | 'from'
  hops: number
  nodes: RouteNode[]
  segs: RouteSeg[]
  via: RouteNode[]
  bandSeq: string
}
export interface NoRoute {
  ti: number
  id: string
  e: EndInfo
  k: number
  other: number
  dir: 'to' | 'from'
}
export interface Transition {
  ti: number
  a: number
  b: number
  routes: FrameRoute[]
  nr: NoRoute[]
  ready: boolean
  allS?: Set<Person>
  allT?: Set<Person>
}
export interface FrameSpec {
  stages: string[][]
  loop?: boolean
}
export interface FrameWhatIf {
  avoid?: Set<number>
  out?: Set<string>
}
export interface ThreadCell {
  o: EndInfo
  a: EndInfo
  ok: boolean
  at: number | 'out-o' | 'out-a' | null
  legs: FrameRoute[]
  hops: number | null
  handover?: { from: EndInfo; to: EndInfo }
}
export interface Threads {
  rows: { o: EndInfo; cells: ThreadCell[] }[]
  n: number
  ok: number
  min: number | null
  max: number | null
  longest: ThreadCell | null
  shortest: ThreadCell | null
}
export interface Frame {
  M: Model
  F: FrameSpec
  W: FrameWhatIf
  avoid: Set<number>
  drop: Set<Person>
  on: Map<string, number>
  ends: EndInfo[][]
  live: EndInfo[][]
  trans: Transition[]
  routes: FrameRoute[]
  nr: NoRoute[]
  req: Map<string, number>
  threads: Threads | null
}

/* ---------- graph primitives ---------- */
/* the people a what-if takes out: everyone in each entity that is out, except people who are on the frame in their own
   right (making the Taskforce HQ unavailable takes out its staff; the Taskforce lead, if on the frame, is made
   unavailable from their own card) */
export const droppedPeople = (
  M: Model,
  out: Set<string> | undefined | null,
  frameIds?: Iterable<string>
) => {
  const d = new Set<Person>(),
    keep = new Set<Person>()
  for (const id of frameIds || [])
    if (!(out && out.has(id))) {
      const x = M.byId(id)
      if (x) for (const p of peopleOf(x)) keep.add(p)
    }
  for (const id of out || []) {
    const x = M.byId(id)
    if (x) for (const p of peopleOf(x)) if (!keep.has(p)) d.add(p)
  }
  return d
}

function stepsFrom(
  M: Model,
  u: Person,
  prev: Map<Person, { u: Person; L: Link } | null>,
  avoid: Set<number>,
  sanctioned: boolean
): Path {
  const steps: Step[] = []
  for (let x: Person | null = u; x; ) {
    const pv = prev.get(x)
    steps.unshift({ p: x, L: pv ? pv.L : null })
    x = pv ? pv.u : null
  }
  for (const st of steps)
    if (st.L)
      st.Ls = (M.pairLinks.get(pairKey(st.L)) || [st.L])
        .filter((x) => !avoid.has(x.m) && (!sanctioned || !x.shadow))
        .sort((a, b) => b.count - a.count)
  return {
    steps,
    hops: steps.length - 1,
    offPlan: steps.filter((st) => st.Ls && st.Ls.every((x) => x.shadow)).length,
    sig: steps.map((st) => st.p.id).join('>'),
  }
}

/* multi-source Dijkstra from the people in src to the nearest person in dst (OA-2's costs) */
export function dijkstra(
  M: Model,
  src: Set<Person>,
  dst: Set<Person>,
  opt: DijkstraOpt = {}
): Path | null {
  const avoid = opt.avoid || new Set<number>(),
    drop = opt.drop,
    sanctioned = !!opt.sanctioned,
    pen = opt.pen
  const dist = new Map<Person, number>(),
    prev = new Map<Person, { u: Person; L: Link } | null>(),
    heap = new Heap<Person>()
  for (const s of src) {
    if (drop && drop.has(s)) continue
    dist.set(s, 0)
    prev.set(s, null)
    heap.push(0, s)
  }
  while (heap.size) {
    const [d, u] = heap.pop()
    if (d > dist.get(u)!) continue
    if (dst.has(u) && !src.has(u)) return stepsFrom(M, u, prev, avoid, sanctioned)
    for (const L of u.adj) {
      if (avoid.has(L.m) || (sanctioned && L.shadow)) continue
      const v = other(L, u)
      if (drop && drop.has(v)) continue
      const nd = d + 1 + 0.4 / (1 + Math.log1p(L.count)) + (pen ? pen.get(pairKey(L)) || 0 : 0)
      if (nd < (dist.has(v) ? dist.get(v)! : Infinity)) {
        dist.set(v, nd)
        prev.set(v, { u, L })
        heap.push(nd, v)
      }
    }
  }
  return null
}

/* can information get from src to dst at all? (breadth-first, ignoring costs) */
export function reach(
  src: Iterable<Person>,
  dst: Set<Person>,
  avoid: Set<number>,
  drop?: Set<Person> | null
) {
  const seen = new Set<Person>(),
    q: Person[] = []
  for (const s of src)
    if (!drop || !drop.has(s)) {
      seen.add(s)
      q.push(s)
    }
  for (let i = 0; i < q.length; i++)
    for (const L of q[i].adj) {
      if (avoid.has(L.m)) continue
      const v = other(L, q[i])
      if (seen.has(v) || (drop && drop.has(v))) continue
      if (dst.has(v)) return true
      seen.add(v)
      q.push(v)
    }
  return false
}

/* hop distance from a set of people to everyone they can reach */
export function bfsHops(src: Iterable<Person>, avoid: Set<number>, drop?: Set<Person> | null) {
  const d = new Map<Person, number>(),
    q: Person[] = []
  for (const s of src)
    if (!drop || !drop.has(s)) {
      d.set(s, 0)
      q.push(s)
    }
  for (let i = 0; i < q.length; i++) {
    const u = q[i],
      du = d.get(u)!
    for (const L of u.adj) {
      if (avoid.has(L.m)) continue
      const v = other(L, u)
      if (d.has(v) || (drop && drop.has(v))) continue
      d.set(v, du + 1)
      q.push(v)
    }
  }
  return d
}

/* a route found from the far end, turned round so it runs the way the information goes (OA-2's ooReverse) */
function reverse(r: Path): Path {
  const st = r.steps,
    n = st.length - 1,
    out: Step[] = []
  for (let j = 0; j <= n; j++) {
    const nx = j ? st[n - j + 1] : null
    out.push({ p: st[n - j].p, L: nx ? nx.L : null, Ls: nx ? nx.Ls : undefined })
  }
  return { ...r, steps: out, sig: out.map((x) => x.p.id).join('>') }
}

/* ---------- the frame ---------- */
function endInfo(M: Model, id: string, k: number, drop: Set<Person>): EndInfo | null {
  const x = M.byId(id)
  if (!x) return null
  const all = peopleOf(x),
    people = all.filter((p) => !drop.has(p))
  return {
    id,
    k,
    x,
    all,
    people,
    ps: new Set(people),
    out: all.length > 0 && !people.length,
    none: !all.length,
    spec: x.kind === 'person' ? 99 : x.depth,
  }
}

const mkRoute = (
  ti: number,
  a: number,
  b: number,
  s: EndInfo,
  t: EndInfo,
  r: Path | null,
  pass: 'to' | 'from'
): FrameRoute => ({
  key: `${ti}:${s.id}>${t.id}`,
  ti,
  a,
  b,
  s,
  t,
  r,
  same: !r,
  pass,
  hops: r ? r.hops : 0,
  nodes: [],
  segs: [],
  via: [],
  bandSeq: '',
})

function transition(
  M: Model,
  ti: number,
  a: number,
  b: number,
  SS: EndInfo[],
  TT: EndInfo[],
  avoid: Set<number>,
  drop: Set<Person>
): Transition {
  const tr: Transition = { ti, a, b, routes: [], nr: [], ready: SS.length > 0 && TT.length > 0 }
  if (!tr.ready) return tr
  const owner = (p: Person, list: EndInfo[]) =>
    list.filter((e) => e.ps.has(p)).sort((x, y) => y.spec - x.spec)[0]
  const kept = new Map<string, FrameRoute>()
  const allT = new Set(TT.flatMap((t) => t.people)),
    allS = new Set(SS.flatMap((s) => s.people))
  tr.allS = allS
  tr.allT = allT
  for (const s of SS) {
    const inside = TT.find((t) => s.people.some((p) => t.ps.has(p)))
    if (inside) {
      kept.set(s.id + '>' + inside.id, mkRoute(ti, a, b, s, inside, null, 'to'))
      continue
    }
    const r = dijkstra(M, s.ps, allT, { avoid, drop })
    if (!r) {
      tr.nr.push({ ti, id: s.id, e: s, k: a, other: b, dir: 'to' })
      continue
    }
    const t = owner(r.steps[r.steps.length - 1].p, TT),
      key = s.id + '>' + t.id
    if (!kept.has(key)) kept.set(key, mkRoute(ti, a, b, s, t, r, 'to'))
  }
  for (const t of TT) {
    if ([...kept.values()].some((v) => v.t === t)) continue
    const inside = SS.find((s) => t.people.some((p) => s.ps.has(p)))
    if (inside) {
      kept.set(inside.id + '>' + t.id, mkRoute(ti, a, b, inside, t, null, 'from'))
      continue
    }
    const r0 = dijkstra(M, t.ps, allS, { avoid, drop })
    if (!r0) {
      tr.nr.push({ ti, id: t.id, e: t, k: b, other: a, dir: 'from' })
      continue
    }
    const r = reverse(r0),
      s = owner(r.steps[0].p, SS)
    kept.set(s.id + '>' + t.id, mkRoute(ti, a, b, s, t, r, 'from'))
  }
  tr.routes = [...kept.values()].sort(
    (x, y) => SS.indexOf(x.s) - SS.indexOf(y.s) || TT.indexOf(x.t) - TT.indexOf(y.t)
  )
  return tr
}

/* a route as places on the board: the two cards it joins, and the units on the way (merged when one unit holds
   several steps in a row). A step inside another entity on the frame becomes a "ghost" of that entity. */
function placeRoute(M: Model, rt: FrameRoute, on: Map<string, number>) {
  if (rt.same) {
    rt.nodes = [
      { id: rt.s.id, card: true, ghost: false, stage: null, ent: null, idx: [0], people: [] },
      { id: rt.t.id, card: true, ghost: false, stage: null, ent: null, idx: [0], people: [] },
    ]
    rt.segs = []
    rt.via = []
    rt.bandSeq = ''
    return
  }
  const st = rt.r!.steps,
    last = st.length - 1,
    nodes: RouteNode[] = []
  st.forEach((x, i) => {
    let id: string | null,
      ghost = false
    if (i === 0) id = rt.s.id
    else if (i === last) id = rt.t.id
    else {
      id = on.has(x.p.id) ? x.p.id : null
      for (let n: Entity | null = x.p.unit; !id && n; n = n.parent) if (on.has(n.id)) id = n.id
      if (id) ghost = true
      else id = 'u:' + x.p.unit.id
    }
    const prev = nodes[nodes.length - 1]
    if (prev && prev.id === id) {
      prev.idx.push(i)
      prev.people.push(x.p)
    } else
      nodes.push({
        id,
        card: i === 0 || i === last,
        ghost,
        stage: ghost ? on.get(id) : null,
        ent: id.startsWith('u:') ? x.p.unit : M.byId(id),
        idx: [i],
        people: [x.p],
      })
  })
  rt.nodes = nodes
  rt.segs = []
  for (let j = 1; j < nodes.length; j++) {
    const A = nodes[j - 1],
      B = nodes[j],
      hop = st[B.idx[0]],
      Ls = hop.Ls && hop.Ls.length ? hop.Ls : [hop.L!]
    const by = new Map<number, number>()
    for (const L of Ls) by.set(L.m, (by.get(L.m) || 0) + L.count)
    const bands = [...by.keys()].sort((x, y) => by.get(y)! - by.get(x)!)
    rt.segs.push({
      a: A.id,
      b: B.id,
      A,
      B,
      bands,
      count: [...by.values()].reduce((s, v) => s + v, 0),
      offPlan: Ls.every((L) => L.shadow),
      from: st[A.idx[A.idx.length - 1]].p,
      to: hop.p,
      step: B.idx[0],
    })
  }
  rt.via = nodes.slice(1, -1)
  rt.bandSeq = bandSeq(M, rt.r!)
}

/* the bands (channels) a route uses, hop by hop, with repeats folded: "Video → Radio" (OA-2's wording) */
export const bandSeq = (M: Model, r: Path) => {
  const out: string[] = []
  for (const st of r.steps.slice(1)) {
    const t = [...new Set((st.Ls && st.Ls.length ? st.Ls : [st.L!]).map((L) => L.m))]
      .map((m) => M.mediums[m].name)
      .join('/')
    if (out[out.length - 1] !== t) out.push(t)
  }
  return out.join(' → ')
}

/* F: { stages: [[ids] x4], loop }   W: { avoid: Set<band index>, out: Set<id> } */
export function computeFrame(M: Model, F: FrameSpec, W: FrameWhatIf): Frame {
  const avoid = W.avoid || new Set<number>(),
    drop = droppedPeople(M, W.out, F.stages.flat())
  const on = new Map<string, number>()
  F.stages.forEach((ids, k) =>
    ids.forEach((id) => {
      if (M.byId(id)) on.set(id, k)
    })
  )
  const ends = F.stages.map((ids, k) =>
    ids.map((id) => endInfo(M, id, k, drop)).filter((e): e is EndInfo => !!e)
  )
  const live = ends.map((a) => a.filter((e) => e.people.length))
  const R: Frame = {
    M,
    F,
    W,
    avoid,
    drop,
    on,
    ends,
    live,
    trans: [],
    routes: [],
    nr: [],
    req: new Map(),
    threads: null,
  }
  transPairs(F.loop).forEach(([a, b], ti) => {
    const tr = transition(M, ti, a, b, live[a], live[b], avoid, drop)
    R.trans.push(tr)
    R.routes.push(...tr.routes)
    R.nr.push(...tr.nr)
  })
  for (const rt of R.routes) placeRoute(M, rt, on)
  R.req = requirements(R)
  R.threads = threads(R)
  return R
}

/* what each transition asks of each entity: a source must reach the next stage, a target must be reached.
   Value: hops of the route that does it, or -1 when there is none. */
function requirements(R: Frame) {
  const m = new Map<string, number>()
  for (const tr of R.trans) {
    if (!tr.ready) continue
    for (const r of tr.routes) {
      if (r.pass === 'to') m.set(`${tr.ti}|o|${r.s.id}`, r.hops)
      const k = `${tr.ti}|i|${r.t.id}`
      if (!m.has(k) || m.get(k)! > r.hops) m.set(k, r.hops)
    }
    for (const n of tr.nr) m.set(`${tr.ti}|${n.dir === 'to' ? 'o' : 'i'}|${n.id}`, -1)
  }
  return m
}

/* ---------- threads: detection to response through the frame ---------- */
function threads(R: Frame): Threads | null {
  const [T0, T1, T2] = R.trans
  if (!T0 || !T0.ready || !T1.ready || !T2.ready) return null
  const rows: Threads['rows'] = []
  for (const o of R.ends[0]) {
    const row = { o, cells: [] as ThreadCell[] }
    rows.push(row)
    for (const a of R.ends[3]) {
      const c: ThreadCell = { o, a, ok: false, at: null, legs: [], hops: null }
      row.cells.push(c)
      if (!o.people.length) {
        c.at = 'out-o'
        continue
      }
      if (!a.people.length) {
        c.at = 'out-a'
        continue
      }
      const r1 = T0.routes.find((r) => r.s === o && r.pass === 'to')
      if (!r1) {
        c.at = 0
        continue
      }
      const r2 = T1.routes.find((r) => r.s === r1.t && r.pass === 'to')
      if (!r2) {
        c.at = 1
        c.legs = [r1]
        continue
      }
      const r3s = T2.routes.filter((r) => r.t === a)
      if (!r3s.length) {
        c.at = 2
        c.legs = [r1, r2]
        continue
      }
      const r3 = r3s.find((r) => r.s === r2.t) || r3s.slice().sort((x, y) => x.hops - y.hops)[0]
      c.ok = true
      c.legs = [r1, r2, r3]
      c.hops = r1.hops + r2.hops + r3.hops
      if (r3.s !== r2.t) c.handover = { from: r2.t, to: r3.s }
    }
  }
  const cells = rows.flatMap((r) => r.cells),
    ok = cells.filter((c) => c.ok)
  return {
    rows,
    n: cells.length,
    ok: ok.length,
    min: ok.length ? Math.min(...ok.map((c) => c.hops!)) : null,
    max: ok.length ? Math.max(...ok.map((c) => c.hops!)) : null,
    longest: ok.slice().sort((x, y) => y.hops! - x.hops!)[0] || null,
    shortest: ok.slice().sort((x, y) => x.hops! - y.hops!)[0] || null,
  }
}

/* ---------- connection status per entity ---------- */
export interface EntityStatus {
  e: EndInfo
  out: boolean
  none: boolean
  problems: NoRoute[]
  ok: boolean
}
export const entityStatus = (R: Frame) => {
  const st = new Map<string, EntityStatus>()
  for (const e of R.ends.flat())
    st.set(e.id, { e, out: e.out, none: e.none, problems: [], ok: !e.out && !e.none })
  for (const n of R.nr) {
    const s = st.get(n.id)
    if (s) {
      s.problems.push(n)
      s.ok = false
    }
  }
  return st
}

/* ---------- the stress test ---------- */
export interface StressCandidate {
  kind: 'band' | 'unit' | 'frame'
  key: string
  label: string
  m?: number
  id?: string
  ent?: Ref | null
  keeps?: Ref[]
  k?: number
}
interface Broken {
  id: string
  dir: string
  ti: number
}
interface Longer extends Broken {
  from: number
  to: number
}
export interface StressPer {
  broken: Broken[]
  longer: Longer[]
  maxPlus: number
}
export interface Stress {
  per: Map<number, StressPer>
  broken: number
  maxPlus: number
  threadsOk: number
  threadsBase: number
  threadsMax: number | null | undefined
  R: Frame
  lost: string[]
  c: StressCandidate
  score: number
}

/* how a scenario compares with the baseline: links that break, and routes that get longer */
function diff(base: Frame, R2: Frame, extraOut: Set<string> | null) {
  const per = new Map<number, StressPer>()
  const get = (ti: number) => {
    if (!per.has(ti)) per.set(ti, { broken: [], longer: [], maxPlus: 0 })
    return per.get(ti)!
  }
  for (const [k, b] of base.req) {
    if (b < 0) continue
    const [ti, dir, id] = k.split('|')
    if (extraOut && extraOut.has(id)) continue // the entity itself is taken out: counted under "lost"
    const s = R2.req.has(k) ? R2.req.get(k)! : -1
    const d = get(+ti)
    if (s < 0) {
      if (!d.broken.some((x) => x.id === id && x.dir === dir)) d.broken.push({ id, dir, ti: +ti })
    } else if (s > b) {
      d.longer.push({ id, dir, ti: +ti, from: b, to: s })
      d.maxPlus = Math.max(d.maxPlus, s - b)
    }
  }
  let broken = 0,
    maxPlus = 0
  for (const d of per.values()) {
    broken += d.broken.length
    maxPlus = Math.max(maxPlus, d.maxPlus)
  }
  const thr = R2.threads,
    thr0 = base.threads
  return {
    per,
    broken,
    maxPlus,
    threadsOk: thr ? thr.ok : 0,
    threadsBase: thr0 ? thr0.ok : 0,
    threadsMax: thr && thr.max,
    R: R2,
  }
}

/* every allowed band, every unit on the way, and every entity on the frame whose loss affects the others */
export const stressCandidates = (R: Frame) => {
  const M = R.M,
    out: StressCandidate[] = [],
    seen = new Set<string>()
  M.mediums.forEach((m, i) => {
    if (!R.avoid.has(i) && M.links.some((L) => L.m === i))
      out.push({ kind: 'band', m: i, key: 'b:' + i, label: 'Lose ' + m.name })
  })
  for (const rt of R.routes)
    for (const n of rt.via || []) {
      if (n.ghost || !n.id.startsWith('u:')) continue
      const uid = n.id.slice(2)
      if (seen.has(uid)) continue
      seen.add(uid)
      // entities on the frame inside this unit stay in when it is taken out (they have their own row)
      const keeps = R.ends
        .flat()
        .filter((e) => !e.out && e.all.some((p) => p.unit === n.ent))
        .map((e) => e.x)
      out.push({
        kind: 'unit',
        id: uid,
        key: 'u:' + uid,
        ent: n.ent,
        keeps,
        label:
          'Lose ' +
          shortName(n.ent) +
          (keeps.length ? ` (keeps ${andList(keeps.map(shortName))})` : ''),
      })
    }
  for (const e of R.ends.flat())
    if (!e.out && !e.none && !seen.has(e.id)) {
      seen.add(e.id)
      out.push({
        kind: 'frame',
        id: e.id,
        key: 'f:' + e.id,
        label: 'Lose ' + shortName(e.x),
        k: e.k,
      })
    }
  return out
}

export const stressOne = (R: Frame, c: StressCandidate): Stress => {
  const W2 = { avoid: new Set(R.avoid), out: new Set(R.W.out || []) }
  if (c.kind === 'band') W2.avoid.add(c.m!)
  else W2.out.add(c.id!)
  const R2 = computeFrame(R.M, R.F, W2)
  const d = diff(R, R2, c.kind === 'band' ? null : new Set([c.id!]))
  // an entity on the frame matters here only if losing it hurts someone else
  const lost = c.kind === 'frame' ? [c.id!] : []
  return { ...d, lost, c, score: d.broken * 100 + (d.threadsBase - d.threadsOk) * 10 + d.maxPlus }
}

/* single people on the way: is the route's job (s reaches stage b, or t is reached from stage a) impossible without them? */
export interface PersonCut {
  p: Person
  rt: FrameRoute
  loop: boolean
}
export const personCuts = (R: Frame) => {
  const out: PersonCut[] = []
  const frameP = new Set(R.ends.flat().flatMap((e) => e.all))
  for (const rt of R.routes) {
    if (rt.same) continue
    const tr = R.trans[rt.ti]
    const src = rt.pass === 'to' ? rt.s.ps : rt.t.ps,
      dst = rt.pass === 'to' ? tr.allT! : tr.allS!
    for (const st of rt.r!.steps.slice(1, -1)) {
      const p = st.p
      if (frameP.has(p)) continue
      const drop = new Set(R.drop)
      drop.add(p)
      const pair = !reach(rt.s.ps, rt.t.ps, R.avoid, drop)
      if (!pair) continue
      const loop = !reach(src, dst, R.avoid, drop)
      out.push({ p, rt, loop })
    }
  }
  return out
}

/* ---------- why there is no route, and what would give one ---------- */
export interface Fix {
  kind: 'band' | 'back' | 'direct' | 'relay' | 'none'
  text: string
  m?: number
  os?: EndInfo[]
  ms?: number[]
  path?: RelayStep[]
}
export const whyNoRoute = (R: Frame, n: NoRoute) => {
  const M = R.M,
    e = n.e,
    others = R.live[n.other],
    otherP = new Set(others.flatMap((x) => x.people))
  const res: { reasons: string[]; fixes: Fix[] } = { reasons: [], fixes: [] }
  const links = e.people.flatMap((p) => p.adj)
  if (!links.length) res.reasons.push('No traffic is recorded for anyone in it.')
  else {
    const usable = e.people.flatMap((p) =>
      p.adj.filter((L) => !R.avoid.has(L.m) && !R.drop.has(other(L, p)))
    )
    if (!usable.length) {
      const bands = [...new Set(links.map((L) => L.m))].filter((m) => R.avoid.has(m))
      res.reasons.push(
        bands.length
          ? `All of its links are on ${andList(bands.map((m) => M.mediums[m].name))}, which ${bands.length > 1 ? 'are' : 'is'} taken away.`
          : 'Everyone it talks to is unavailable.'
      )
    } else {
      const seen = bfsHops(e.ps, R.avoid, R.drop),
        units = new Set([...seen.keys()].map((p) => p.unit))
      const ppl = seen.size - e.people.length
      let anc: Entity | null = null
      for (const u of units) anc = anc ? lca(anc, u) : u
      if (!ppl)
        res.reasons.push(
          `Its people only talk to each other: nobody outside ${shortName(e.x)} is on record.`
        )
      else if (anc && anc !== M.root && anc.depth >= 2)
        res.reasons.push(
          `Its traffic never leaves ${shortName(anc)}: it reaches ${pluralN(ppl, 'other person', 'other people')} there, none of them in ${STAGES[n.other]}.`
        )
      else
        res.reasons.push(
          `It reaches ${pluralN(ppl, 'other person', 'other people')} in ${pluralN(units.size, 'unit')}, but no chain of links gets to anyone in ${STAGES[n.other]}.`
        )
    }
  }
  // fixes: a band to give back, someone to bring back, a band in common with nobody talking on it, a possible relay
  for (const m of R.avoid) {
    const av = new Set(R.avoid)
    av.delete(m)
    if (reach(e.ps, otherP, av, R.drop))
      res.fixes.push({ kind: 'band', m, text: `Allow ${M.mediums[m].name} again` })
  }
  if (R.drop.size && reach(e.ps, otherP, R.avoid, new Set()))
    res.fixes.push({ kind: 'back', text: 'Bring back what is unavailable' })
  const mine = bandsOf(e.x),
    byBands = new Map<string, { ms: number[]; os: EndInfo[] }>()
  for (const o of others) {
    const shared = [...mine].filter((m) => bandsOf(o.x).has(m) && !R.avoid.has(m))
    if (!shared.length) continue
    const k = shared.join(',')
    if (!byBands.has(k)) byBands.set(k, { ms: shared, os: [] })
    byBands.get(k)!.os.push(o)
  }
  for (const g of byBands.values())
    res.fixes.push({
      kind: 'direct',
      os: g.os,
      ms: g.ms,
      text: `It shares ${andList(g.ms.map((m) => M.mediums[m].name))} with ${andList(g.os.map((o) => o.x.name))}, but they have never talked: a direct link would connect it`,
    })
  if (!byBands.size) {
    const rp = relayPath(
      M,
      e.x,
      others.map((o) => o.x),
      R.avoid
    )
    if (rp)
      res.fixes.push({
        kind: 'relay',
        path: rp,
        text:
          'A relay the channel plan allows, not used yet: ' +
          rp.map((x, i) => (i ? `–${M.mediums[x.m!].name}→ ` : '') + shortName(x.u)).join(' '),
      })
    else
      res.fixes.push({
        kind: 'none',
        text: `No unit it shares a channel with leads to ${STAGES[n.other]}: it needs a new channel`,
      })
  }
  return res
}

export function lca(a: Entity, b: Entity): Entity | null {
  const A = new Set<Entity>()
  for (let n: Entity | null = a; n; n = n.parent) A.add(n)
  for (let n: Entity | null = b; n; n = n.parent) if (A.has(n)) return n
  return null
}

/* shortest chain of units where each pair shares an equipped band (OA-2's "possible relay") */
export interface RelayStep {
  u: Entity
  m: number | null
}
export function relayPath(
  M: Model,
  fromX: Ref,
  toXs: Ref[],
  avoid: Set<number>
): RelayStep[] | null {
  const ok = (m: number) => !avoid.has(m)
  const unitsOf = (x: Ref) =>
    x.kind === 'person' ? [x.unit] : x.units.filter((u) => u.people.length)
  const src = unitsOf(fromX),
    dst = new Set(toXs.flatMap(unitsOf))
  const prev = new Map<Entity, { u: Entity; m: number } | null>(src.map((u) => [u, null])),
    q = [...src]
  const pool = M.units.filter((u) => u.people.length && [...u.avail!].some(ok))
  for (let i = 0; i < q.length && i < 4000; i++) {
    const u = q[i]
    for (const v of pool) {
      if (prev.has(v)) continue
      const ms = [...u.avail!].filter((x) => ok(x) && v.avail!.has(x))
      if (!ms.length) continue
      prev.set(v, { u, m: ms[0] })
      if (dst.has(v)) {
        const out: RelayStep[] = []
        for (let x: Entity | null = v; x; ) {
          const pv = prev.get(x)
          out.unshift({ u: x, m: pv ? pv.m : null })
          x = pv ? pv.u : null
        }
        return out
      }
      q.push(v)
    }
  }
  return null
}

/* ---------- findings: what the routes mean, most serious first ---------- */
export const SEV = { critical: 0, serious: 1, warning: 2, info: 3, good: 4 } as const
export type Sev = keyof typeof SEV
export interface Highlight {
  cards?: string[]
  units?: string[]
  ti?: number[]
  routes?: string[]
  person?: string
  band?: number
  thread?: string[]
}
export interface Finding {
  sev: Sev
  kind: string
  title: string
  text: string
  hl: Highlight
  fixes?: Fix[]
  what?: { out?: string; avoid?: number }
  n?: NoRoute
  score: number
}

/* "Upriver Outreach Team can no longer reach Assess; East Coast GH Isolation Ward can no longer be reached from Decide" */
export function brokenPhrase(R: Frame, list: Broken[]) {
  const M = R.M,
    groups = new Map<string, { tr: Transition; dir: string; names: string[] }>()
  for (const b of list) {
    const key = b.ti + b.dir
    if (!groups.has(key)) groups.set(key, { tr: R.trans[b.ti], dir: b.dir, names: [] })
    const x = M.byId(b.id),
      g = groups.get(key)!
    if (x && !g.names.includes(x.name)) g.names.push(x.name)
  }
  return [...groups.values()]
    .map((g) => {
      const n = g.names,
        few = n.length > 3 ? `${n.slice(0, 3).join(', ')} and ${n.length - 3} more` : andList(n)
      return g.dir === 'o'
        ? `${few} can no longer reach ${STAGES[g.tr.b]}`
        : `${few} can no longer be reached from ${STAGES[g.tr.a]}`
    })
    .join('; ')
}

export const findings = (R: Frame, stress: Stress[] | null, cuts: PersonCut[] | null) => {
  const M = R.M,
    out: Finding[] = [],
    F = R.F,
    nm = (x: Ref | null) => (x ? x.name : ''),
    sn = shortName
  const add = (f: Finding) => out.push(f)
  const mName = (m: number) => M.mediums[m].name

  // empty stages
  F.stages.forEach((ids, k) => {
    if (!ids.length)
      add({
        sev: 'info',
        kind: 'empty',
        title: `${STAGES[k]} is empty`,
        text: `Add ${['the ones who detect it first', 'who makes sense of what they detect', 'who decides', 'who responds'][k]} to see the routes ${k ? 'into and out of' : 'out of'} this stage.`,
        hl: {},
        score: 0,
      })
  })

  // taken out by the what-if
  for (const e of R.ends.flat())
    if (e.out)
      add({
        sev: 'critical',
        kind: 'out',
        title: `Unavailable: ${nm(e.x)}`,
        text: 'Unavailable in this what-if, so it neither sends nor receives.',
        hl: { cards: [e.id] },
        score: 50,
      })

  // no route
  for (const n of R.nr) {
    const why = whyNoRoute(R, n)
    const dirTxt =
      n.dir === 'to'
        ? `cannot reach ${STAGES[n.other]}`
        : `cannot be reached from ${STAGES[n.other]}`
    add({
      sev: 'critical',
      kind: 'noroute',
      title: `No route: ${nm(n.e.x)} ${dirTxt}`,
      text: why.reasons.join(' '),
      fixes: why.fixes,
      hl: { cards: [n.id], ti: [n.ti] },
      n,
      score: 90,
    })
  }

  // units on the way, and entities on the frame, whose loss cuts others off or slows them down
  if (stress)
    for (const d of stress) {
      const c = d.c
      if (c.kind === 'band') continue
      const ent = M.byId(c.id!)
      const broken = [...d.per.values()].flatMap((x) => x.broken),
        longer = [...d.per.values()].flatMap((x) => x.longer)
      const thr = d.threadsBase - d.threadsOk
      const thrTxt =
        thr > 0
          ? ` ${thr === d.threadsBase ? `All ${d.threadsBase}` : `${thr} of ${d.threadsBase}`} detection-to-response threads break.`
          : ''
      const worst = longer.slice().sort((x, y) => y.to - y.from - (x.to - x.from))[0]
      const worstTxt = worst
        ? `${nm(M.byId(worst.id))} takes ${worst.to} hops instead of ${worst.from}`
        : ''
      if (c.kind === 'frame') {
        const alone = R.live[c.k!].length === 1
        if (alone && (broken.length || thr))
          add({
            sev: 'serious',
            kind: 'alone',
            title: `Only one in ${STAGES[c.k!]}: ${nm(ent)}`,
            text: `There is no alternate. If ${nm(ent)} is lost, ${brokenPhrase(R, broken)}.${thrTxt}`,
            hl: { cards: [c.id!] },
            what: { out: c.id },
            score: 75,
          })
        else if (broken.length)
          add({
            sev: 'serious',
            kind: 'carrier',
            title: `Others depend on ${nm(ent)}`,
            text: `If ${nm(ent)} is lost, ${brokenPhrase(R, broken)}.${thrTxt}`,
            hl: { cards: [c.id!, ...broken.map((b) => b.id)] },
            what: { out: c.id },
            score: 65 + broken.length,
          })
        else if (d.maxPlus >= 2)
          add({
            sev: 'warning',
            kind: 'backup',
            title: `Slow backup for ${nm(ent)}`,
            text: `If ${nm(ent)} is lost, every route still works, but ${worstTxt}.`,
            hl: { cards: [c.id!, worst.id] },
            what: { out: c.id },
            score: 28 + d.maxPlus,
          })
        continue
      }
      const keepTxt =
        c.keeps && c.keeps.length
          ? ` (${andList(c.keeps.map(nm))} ${c.keeps.length > 1 ? 'are' : 'is'} on the frame and stay${c.keeps.length > 1 ? '' : 's'} in.)`
          : ''
      if (broken.length)
        add({
          sev: 'critical',
          kind: 'spof-unit',
          title: `Single point of failure: ${nm(ent)}`,
          text: `Without it, ${brokenPhrase(R, broken)}.${thrTxt}${keepTxt}`,
          hl: { units: [c.id!], cards: broken.map((b) => b.id) },
          what: { out: c.id },
          score: 80 + broken.length,
        })
      else if (d.maxPlus > 0)
        add({
          sev: 'warning',
          kind: 'bottleneck',
          title: `Bottleneck: ${nm(ent)}`,
          text: `Every route still works without it, but ${pluralN(longer.length, 'route')} get${longer.length === 1 ? 's' : ''} longer: ${worstTxt}.${keepTxt}`,
          hl: { units: [c.id!], cards: longer.map((x) => x.id) },
          what: { out: c.id },
          score: 30 + d.maxPlus,
        })
    }

  // one person carries it
  if (cuts) {
    const byP = new Map<Person, PersonCut[]>()
    for (const c of cuts) {
      if (!byP.has(c.p)) byP.set(c.p, [])
      byP.get(c.p)!.push(c)
    }
    for (const [p, cs] of byP) {
      const loop = cs.some((c) => c.loop)
      const pairs = [...new Set(cs.map((c) => `${sn(c.rt.s.x)} → ${sn(c.rt.t.x)}`))]
      add({
        sev: loop ? 'serious' : 'warning',
        kind: 'person',
        title: `One person carries it: ${p.name}`,
        text: `${p.role || 'Person'}, ${sn(p.unit)}. Every route ${andList(pairs)} passes through this one person${loop ? ', and there is no other way through' : '; without them the frame finds a longer way round'}.`,
        hl: { units: [p.unit.id], routes: cs.map((c) => c.rt.key), person: p.id },
        what: { out: p.id },
        score: loop ? 60 : 20,
      })
    }
  }

  // bands the frame cannot lose
  if (stress) {
    const bands = stress.filter((d) => d.c.kind === 'band')
    const hard = bands.filter((d) => d.broken),
      soft = bands.filter((d) => !d.broken && d.maxPlus)
    for (const d of hard) {
      const broken = [...d.per.values()].flatMap((x) => x.broken),
        thr = d.threadsBase - d.threadsOk
      add({
        sev: 'serious',
        kind: 'band',
        title: `Can't lose ${mName(d.c.m!)}`,
        text: `Without ${mName(d.c.m!)}, ${brokenPhrase(R, broken)}.${thr ? ` ${thr} of ${d.threadsBase} detection-to-response threads break.` : ''}`,
        hl: { band: d.c.m, cards: broken.map((b) => b.id) },
        what: { avoid: d.c.m },
        score: 70 + d.broken,
      })
    }
    if (soft.length) {
      const parts = soft
        .slice()
        .sort((x, y) => y.maxPlus - x.maxPlus)
        .map((d) => {
          const w = [...d.per.values()]
            .flatMap((x) => x.longer)
            .sort((x, y) => y.to - y.from - (x.to - x.from))[0]
          return `without ${mName(d.c.m!)}, ${sn(M.byId(w.id))} takes ${w.to} hops instead of ${w.from}`
        })
      add({
        sev: 'info',
        kind: 'band-soft',
        title: `Slower without ${andList(soft.map((d) => mName(d.c.m!)))}`,
        text: `Every route survives the loss of ${soft.length > 1 ? 'any one of these channels' : 'this channel'}, but takes longer: ${parts.join('; ')}.`,
        hl: { cards: [] },
        score: 5,
      })
    }
    if (bands.length && !hard.length && R.routes.length)
      add({
        sev: 'good',
        kind: 'band-ok',
        title: 'Survives losing any one channel',
        text: 'Take away any single channel and every route still has a way through.',
        hl: {},
        score: 1,
      })
    if (
      !stress.some((d) => d.c.kind === 'unit' && d.broken) &&
      R.routes.some((r) => r.via && r.via.length)
    )
      add({
        sev: 'good',
        kind: 'unit-ok',
        title: 'No single unit on the way can break it',
        text: 'Every unit the routes pass through has a way round it.',
        hl: {},
        score: 1,
      })
  }

  // off-plan links the routes rely on
  for (const rt of R.routes) {
    if (rt.same || !rt.r!.offPlan) continue
    const seg = rt.segs.find((s) => s.offPlan)
    const alt = dijkstra(M, rt.s.ps, rt.t.ps, { avoid: R.avoid, drop: R.drop, sanctioned: true })
    const lacking = seg
      ? [
          ...new Set(
            [seg.from, seg.to].filter((p) => !p.avail.has(seg.bands[0])).map((p) => sn(p.unit))
          ),
        ]
      : []
    add({
      sev: alt ? 'info' : 'warning',
      kind: 'offplan',
      title: `Off-plan link: ${sn(rt.s.x)} → ${sn(rt.t.x)}`,
      text: `${seg ? `The ${andList(seg.bands.map(mName))} hop from ${seg.from.name} to ${seg.to.name} is on a channel ${andList(lacking)} ${lacking.length > 1 ? 'are' : 'is'} not set up for (a personal phone or a borrowed handset, or an out-of-date channel list). ` : ''}${alt ? (alt.hops > rt.hops ? `A route on planned channels takes ${pluralN(alt.hops - rt.hops, 'more hop')}.` : 'A route on planned channels is just as short.') : 'There is no route on planned channels.'}`,
      hl: { routes: [rt.key] },
      score: alt ? 8 : 25,
    })
  }

  // long routes, and links that could exist (both ends equipped for a band, never used)
  const twoHop: FrameRoute[] = []
  for (const rt of R.routes) {
    if (rt.same || rt.hops < 2) continue
    const shared = [...bandsOf(rt.s.x)].filter((m) => bandsOf(rt.t.x).has(m) && !R.avoid.has(m))
    if (shared.length && rt.hops >= 3)
      add({
        sev: 'info',
        kind: 'shortcut',
        title: `Shortcut: ${sn(rt.s.x)} ↔ ${sn(rt.t.x)}`,
        text: `Both are set up for ${andList(shared.map(mName))} but have never talked. A direct link would cut this route from ${rt.hops} hops to 1.`,
        hl: { routes: [rt.key] },
        score: 6 + rt.hops,
      })
    else if (shared.length) twoHop.push(rt)
    if (rt.hops >= 4)
      add({
        sev: 'warning',
        kind: 'long',
        title: `Long route: ${sn(rt.s.x)} → ${sn(rt.t.x)}`,
        text: `${rt.hops} hops (${rt.bandSeq}), through ${andList(rt.via.map((n) => sn(n.ent)))}. Every hand-over adds delay and a chance of error.`,
        hl: { routes: [rt.key] },
        score: 10 + rt.hops,
      })
  }
  if (twoHop.length)
    add({
      sev: 'info',
      kind: 'shortcut2',
      title: `${pluralN(twoHop.length, 'two-hop route')} could be direct`,
      text: `The two ends share a channel but have never talked: ${andList(twoHop.map((rt) => `${sn(rt.s.x)} ↔ ${sn(rt.t.x)}`))}.`,
      hl: { routes: twoHop.map((rt) => rt.key) },
      score: 4,
    })

  // the loop as a whole
  const T = R.threads
  if (T && T.longest) {
    const c = T.longest
    add({
      sev: 'info',
      kind: 'thread',
      title: `Longest detection-to-response thread: ${pluralN(c.hops!, 'hop')}`,
      text: `${[c.o.x, c.legs[0].t.x, c.legs[1].t.x, c.a.x].map(sn).join(' → ')}. The shortest is ${pluralN(T.min!, 'hop')}.`,
      hl: { thread: [c.o.id, c.a.id], routes: c.legs.map((r) => r.key) },
      score: 3,
    })
  }

  out.sort((a, b) => SEV[a.sev] - SEV[b.sev] || (b.score || 0) - (a.score || 0))
  return out
}

/* ---------- the verdict: one line for the top of the panel ---------- */
export interface Verdict {
  status: 'incomplete' | 'broken' | 'fragile' | 'ok'
  head: string
  sub: string
  connected: number
  total: number
  threads: Threads | null
  spof: number | null
  hardBands: string[] | null
}
export const verdict = (R: Frame, stress: Stress[] | null): Verdict => {
  const st = entityStatus(R),
    all = [...st.values()]
  const empty = R.F.stages
    .map((a, k) => (a.length ? null : STAGES[k]))
    .filter((x): x is (typeof STAGES)[number] => !!x)
  const connected = all.filter((s) => s.ok).length,
    total = all.length
  const bad = all.filter((s) => !s.ok)
  const spof = stress ? stress.filter((d) => d.c.kind === 'unit' && d.broken).length : null
  const hardBands = stress
    ? stress.filter((d) => d.c.kind === 'band' && d.broken).map((d) => R.M.mediums[d.c.m!].name)
    : null
  let status: Verdict['status'], head: string, sub: string
  if (empty.length) {
    status = 'incomplete'
    head = 'Frame not complete'
    sub = `${andList(empty)} ${empty.length > 1 ? 'are' : 'is'} empty.`
  } else if (bad.length) {
    status = 'broken'
    head = 'The loop is broken'
    sub = `${pluralN(bad.length, 'entity', 'entities')} of ${total} ${bad.length === 1 ? 'is' : 'are'} cut off: ${andList(bad.slice(0, 3).map((s) => s.e.x.name))}${bad.length > 3 ? '…' : ''}.`
  } else if (spof || (hardBands && hardBands.length)) {
    status = 'fragile'
    head = 'The loop closes, but it is fragile'
    sub =
      [
        spof
          ? `${pluralN(spof, 'unit')} on the way ${spof === 1 ? 'is a single point' : 'are single points'} of failure`
          : null,
        hardBands && hardBands.length ? `it can't lose ${andList(hardBands)}` : null,
      ]
        .filter(Boolean)
        .join('; ') + '.'
    sub = cap(sub)
  } else {
    status = 'ok'
    head = 'The loop closes'
    sub = stress
      ? 'No single unit or channel on the way can break it.'
      : 'Checking what it depends on…'
  }
  const T = R.threads
  return { status, head, sub, connected, total, threads: T, spof, hardBands }
}
