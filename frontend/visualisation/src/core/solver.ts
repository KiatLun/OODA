/* OA-4 · cut, force or protect
   For information that has to get from A to B, the three questions a frame raises once it is built:
   - Cut it: the fewest bands to jam, units on the way to take out, or links between two units to jam, after which
     nothing from A reaches B.
   - Force it onto a band: the fewest to deny so that every route left uses that band somewhere, while A still reaches
     B; and whether the band alone carries a route.
   - Protect it: a cut of one is what every route needs (the band, the unit or the link to keep up).
   Bands are tried exhaustively, person to person (there are only a handful). Units and links are worked out unit to
   unit with a max-flow min-cut, treating each unit as able to pass a message between its own people. That can only make
   a cut bigger than the least possible, never too small, and every answer is checked person to person before it is
   returned.
   A what-if W is { avoid: Set<band>, drop: Set<person>, ban: Set<link key>, onPlan: bool }; a link key is
   "unit id|unit id|band" with the two unit ids in sorted order.
   Works on the model OA-2, OA-3 and OA-4 share. Runs in the browser and in Node (tests). */
import { other } from './model'
import type { Entity, Link, Model, Person } from './types'

/** What the solver needs of a model. */
export type SolverModel = Pick<Model, 'mediums' | 'links' | 'units'>
export interface SolverWhatIf {
  avoid?: Set<number>
  drop?: Set<Person>
  ban?: Set<string>
  onPlan?: boolean
}
interface W {
  avoid: Set<number>
  drop: Set<Person>
  ban: Set<string>
  onPlan: boolean
}
export interface LinkPick {
  u: Entity
  v: Entity
  m: number
  key: string
}
export interface BandSets {
  sets: number[][]
  size: number
}
export type UnitAnswer =
  | { units: Entity[]; none?: undefined }
  | { units?: undefined; none: 'same' | 'apart' | 'direct' | 'unchecked' | 'kills' }
export type LinkAnswer =
  | { links: LinkPick[]; none?: undefined }
  | { links?: undefined; none: 'same' | 'apart' | 'unchecked' | 'kills' }
export interface CutAnswer {
  same?: boolean
  connected?: boolean
  bands?: BandSets | null
  units?: UnitAnswer
  links?: LinkAnswer
}
export interface ForceAnswer extends CutAnswer {
  onlyOn?: boolean
  blocked?: boolean
  already?: boolean
  never?: boolean
}

const NONE = new Set<never>(),
  INF = 1e9

/* a link between two units on one band: the thing jamming acts on */
export const chanKey = (L: Link) =>
  L.ck ||
  (L.ck =
    (L.a.unit.id < L.b.unit.id
      ? L.a.unit.id + '|' + L.b.unit.id
      : L.b.unit.id + '|' + L.a.unit.id) +
    '|' +
    L.m)
export const parseKey = (k: string) => {
  const i = k.lastIndexOf('|'),
    j = k.lastIndexOf('|', i - 1)
  return { u: k.slice(0, j), v: k.slice(j + 1, i), m: +k.slice(i + 1) }
}

const norm = (w?: SolverWhatIf | null): W => ({
  avoid: (w && w.avoid) || NONE,
  drop: (w && w.drop) || NONE,
  ban: (w && w.ban) || NONE,
  onPlan: !!(w && w.onPlan),
})
const usable = (L: Link, w: W, without?: number | null) =>
  L.m !== without &&
  !w.avoid.has(L.m) &&
  !(w.onPlan && L.shadow) &&
  !w.drop.has(L.a) &&
  !w.drop.has(L.b) &&
  !(w.ban.size && w.ban.has(chanKey(L)))
const toSet = <T>(a: Iterable<T>) => (a instanceof Set ? (a as Set<T>) : new Set(a))

/* can anything from src reach dst, leaving out one band if asked? */
export const reachW = (
  src: Iterable<Person>,
  dst: Set<Person>,
  w?: SolverWhatIf | null,
  without?: number | null
) => {
  const W = norm(w)
  const seen = new Set<Person>(),
    q: Person[] = []
  for (const s of src)
    if (!W.drop.has(s)) {
      if (dst.has(s)) return true
      seen.add(s)
      q.push(s)
    }
  for (let i = 0; i < q.length; i++) {
    const u = q[i]
    for (const L of u.adj) {
      if (!usable(L, W, without)) continue
      const v = other(L, u)
      if (seen.has(v)) continue
      if (dst.has(v)) return true
      seen.add(v)
      q.push(v)
    }
  }
  return false
}

/* is there a route that uses band m somewhere before it arrives? (a route ends at the first person of dst it meets) */
export const reachVia = (
  src: Iterable<Person>,
  dst: Set<Person>,
  w: SolverWhatIf | null | undefined,
  m: number
) => {
  const W = norm(w)
  const seen = [new Set<Person>(), new Set<Person>()],
    q: [Person, number][] = []
  for (const s of src)
    if (!W.drop.has(s)) {
      seen[0].add(s)
      q.push([s, 0])
    }
  for (let i = 0; i < q.length; i++) {
    const [u, k] = q[i]
    for (const L of u.adj) {
      if (!usable(L, W)) continue
      const v = other(L, u),
        k2 = k || L.m === m ? 1 : 0
      if (dst.has(v)) {
        if (k2) return true
        continue
      }
      if (seen[k2].has(v)) continue
      seen[k2].add(v)
      q.push([v, k2])
    }
  }
  return false
}

/* ---------- max-flow (Edmonds-Karp; the graphs are a few hundred nodes) ---------- */
interface Arc {
  to: number
  c: number
  r: number
}
class Flow {
  n: number
  g: Arc[][]
  constructor(n: number) {
    this.n = n
    this.g = Array.from({ length: n }, () => [])
  }
  add(a: number, b: number, c: number) {
    this.g[a].push({ to: b, c, r: this.g[b].length })
    this.g[b].push({ to: a, c: 0, r: this.g[a].length - 1 })
  }
  run(s: number, t: number) {
    let flow = 0
    for (;;) {
      const pv = new Int32Array(this.n).fill(-1),
        pe = new Int32Array(this.n).fill(-1),
        q = [s]
      pv[s] = s
      for (let i = 0; i < q.length && pv[t] < 0; i++) {
        const u = q[i],
          es = this.g[u]
        for (let j = 0; j < es.length; j++) {
          const e = es[j]
          if (e.c > 0 && pv[e.to] < 0) {
            pv[e.to] = u
            pe[e.to] = j
            q.push(e.to)
          }
        }
      }
      if (pv[t] < 0) return flow
      let b = Infinity
      for (let v = t; v !== s; v = pv[v]) b = Math.min(b, this.g[pv[v]][pe[v]].c)
      for (let v = t; v !== s; v = pv[v]) {
        const e = this.g[pv[v]][pe[v]]
        e.c -= b
        this.g[v][e.r].c += b
      }
      flow += b
      if (flow >= INF) return flow
    }
  }
  /* the nodes still reachable from s once the flow is maxed: the s side of a minimum cut */
  side(s: number) {
    const seen = new Uint8Array(this.n),
      q = [s]
    seen[s] = 1
    for (let i = 0; i < q.length; i++)
      for (const e of this.g[q[i]])
        if (e.c > 0 && !seen[e.to]) {
          seen[e.to] = 1
          q.push(e.to)
        }
    return seen
  }
}

/* the links between units a what-if leaves usable: one entry per pair of units, with the bands on it */
interface UnitPair {
  u: Entity
  v: Entity
  bands: Set<number>
  count: number
}
function unitPairs(M: SolverModel, W: W, without?: number | null) {
  const pairs = new Map<string, UnitPair>()
  for (const L of M.links) {
    if (!usable(L, W, without)) continue
    const u = L.a.unit,
      v = L.b.unit
    if (u === v) continue
    const [x, y] = u.id < v.id ? [u, v] : [v, u],
      k = x.id + '|' + y.id
    let p = pairs.get(k)
    if (!p) pairs.set(k, (p = { u: x, v: y, bands: new Set(), count: 0 }))
    p.bands.add(L.m)
    p.count += L.count
  }
  return pairs
}
const unitsOf = (ps: Set<Person>) => new Set([...ps].map((p) => p.unit))
function indexUnits(SU: Set<Entity>, TU: Set<Entity>, pairs: Map<string, UnitPair>) {
  const ix = new Map<Entity, number>(),
    add = (u: Entity) => {
      if (!ix.has(u)) ix.set(u, ix.size)
    }
  SU.forEach(add)
  TU.forEach(add)
  for (const p of pairs.values()) {
    add(p.u)
    add(p.v)
  }
  return ix
}

/* the fewest units to take out so nothing gets through: each unit a node of capacity 1 (A's and B's own units are
   never candidates) */
export const unitCut = (
  M: SolverModel,
  src: Set<Person>,
  dst: Set<Person>,
  w?: SolverWhatIf | null,
  without?: number | null
): UnitAnswer => {
  const W = norm(w)
  const SU = unitsOf(src),
    TU = unitsOf(dst)
  for (const u of SU) if (TU.has(u)) return { none: 'same' }
  const pairs = unitPairs(M, W, without),
    ix = indexUnits(SU, TU, pairs),
    n = ix.size,
    s = 2 * n,
    t = 2 * n + 1,
    F = new Flow(2 * n + 2)
  for (const [u, i] of ix) F.add(2 * i, 2 * i + 1, SU.has(u) || TU.has(u) ? INF : 1)
  for (const p of pairs.values()) {
    const a = ix.get(p.u)!,
      b = ix.get(p.v)!
    F.add(2 * a + 1, 2 * b, INF)
    F.add(2 * b + 1, 2 * a, INF)
  }
  for (const u of SU) F.add(s, 2 * ix.get(u)!, INF)
  for (const u of TU) F.add(2 * ix.get(u)! + 1, t, INF)
  const f = F.run(s, t)
  if (f === 0) return { none: 'apart' }
  if (f >= INF) return { none: 'direct' }
  const side = F.side(s),
    units: Entity[] = []
  for (const [u, i] of ix) if (side[2 * i] && !side[2 * i + 1]) units.push(u)
  return { units }
}

/* the fewest links between two units (one band each) to jam so nothing gets through */
export const linkCut = (
  M: SolverModel,
  src: Set<Person>,
  dst: Set<Person>,
  w?: SolverWhatIf | null,
  without?: number | null
): LinkAnswer => {
  const W = norm(w)
  const SU = unitsOf(src),
    TU = unitsOf(dst)
  for (const u of SU) if (TU.has(u)) return { none: 'same' }
  const pairs = unitPairs(M, W, without),
    ix = indexUnits(SU, TU, pairs),
    n = ix.size,
    s = n,
    t = n + 1,
    F = new Flow(n + 2)
  for (const p of pairs.values()) {
    const a = ix.get(p.u)!,
      b = ix.get(p.v)!
    F.add(a, b, p.bands.size)
    F.add(b, a, p.bands.size)
  }
  for (const u of SU) F.add(s, ix.get(u)!, INF)
  for (const u of TU) F.add(ix.get(u)!, t, INF)
  const f = F.run(s, t)
  if (f === 0) return { none: 'apart' }
  const side = F.side(s),
    links: LinkPick[] = []
  for (const p of pairs.values())
    if (side[ix.get(p.u)!] !== side[ix.get(p.v)!])
      for (const m of [...p.bands].sort((a, b) => a - b))
        links.push({ u: p.u, v: p.v, m, key: p.u.id + '|' + p.v.id + '|' + m })
  return { links }
}

function* combos<T>(a: T[], k: number, start = 0, pre: T[] = []): Generator<T[]> {
  if (pre.length === k) {
    yield pre.slice()
    return
  }
  for (let i = start; i < a.length; i++) {
    pre.push(a[i])
    yield* combos(a, k, i + 1, pre)
    pre.pop()
  }
}
/* the fewest bands to jam for which test() holds (every set of that size, up to max) */
function bandSets(
  M: SolverModel,
  W: W,
  skip: number | null,
  test: (w: W) => boolean,
  max = 3
): BandSets | null {
  const bands = M.mediums
    .map((_, i) => i)
    .filter((m) => m !== skip && !W.avoid.has(m) && M.links.some((L) => L.m === m))
  for (let k = 1; k <= bands.length; k++) {
    const hits: number[][] = []
    for (const set of combos(bands, k)) {
      if (test({ ...W, avoid: new Set([...W.avoid, ...set]) })) {
        hits.push(set)
        if (hits.length >= max) break
      }
    }
    if (hits.length) return { sets: hits, size: k }
  }
  return null
}

/* the what-if an answer adds */
const withUnits = (W: W, units: Entity[]): W => {
  const d = new Set(W.drop)
  for (const u of units) for (const p of u.people) d.add(p)
  return { ...W, drop: d }
}
const withLinks = (W: W, links: LinkPick[]): W => ({
  ...W,
  ban: new Set([...W.ban, ...links.map((l) => l.key)]),
})

/* A → B under a what-if: does it get through, and the smallest ways to cut it */
export const cut = (
  M: SolverModel,
  srcPeople: Iterable<Person>,
  dstPeople: Iterable<Person>,
  w?: SolverWhatIf | null
): CutAnswer => {
  const W = norm(w)
  const src = toSet(srcPeople),
    dst = toSet(dstPeople)
  if ([...src].some((p) => dst.has(p))) return { same: true }
  if (!reachW(src, dst, W)) return { connected: false }
  const isCut = (W2: W) => !reachW(src, dst, W2)
  const bands = bandSets(M, W, null, isCut)
  let units = unitCut(M, src, dst, W),
    links = linkCut(M, src, dst, W)
  if (units.units && !isCut(withUnits(W, units.units))) units = { none: 'unchecked' }
  if (links.links && !isCut(withLinks(W, links.links))) links = { none: 'unchecked' }
  return { connected: true, bands, units, links }
}

/* make every route from A to B use band m: the fewest to deny that still leaves A a way to B */
export const force = (
  M: SolverModel,
  srcPeople: Iterable<Person>,
  dstPeople: Iterable<Person>,
  m: number,
  w?: SolverWhatIf | null
): ForceAnswer => {
  const W = norm(w)
  const src = toSet(srcPeople),
    dst = toSet(dstPeople)
  if ([...src].some((p) => dst.has(p))) return { same: true }
  if (!reachW(src, dst, W)) return { connected: false }
  const only = { ...W, avoid: new Set(M.mediums.map((_, i) => i).filter((i) => i !== m)) }
  const base = { connected: true, onlyOn: !W.avoid.has(m) && reachW(src, dst, only) }
  if (W.avoid.has(m)) return { ...base, blocked: true }
  if (!reachW(src, dst, W, m)) return { ...base, already: true }
  if (!reachVia(src, dst, W, m)) return { ...base, never: true }
  // forced: without band m nothing gets through; kept: with it, something still does
  const forced = (W2: W) => !reachW(src, dst, W2, m),
    kept = (W2: W) => reachW(src, dst, W2)
  const bands = bandSets(M, W, m, (W2) => forced(W2) && kept(W2))
  let units = unitCut(M, src, dst, W, m),
    links = linkCut(M, src, dst, W, m)
  // 'kills': the smallest set also cuts the route over band m, so it would cut A from B altogether
  if (units.units) {
    const W2 = withUnits(W, units.units)
    units = !forced(W2) ? { none: 'unchecked' } : !kept(W2) ? { none: 'kills' } : units
  }
  if (links.links) {
    const W2 = withLinks(W, links.links)
    links = !forced(W2) ? { none: 'unchecked' } : !kept(W2) ? { none: 'kills' } : links
  }
  return { ...base, bands, units, links }
}
