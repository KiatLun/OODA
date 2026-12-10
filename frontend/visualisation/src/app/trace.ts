/* Trace: routes through their stops (A → B → C…), each leg traced through people who talk to each other on the
   channels allowed, the what-if (channels taken away, units made unavailable, links taken down), and the cut, force or
   protect answers (core/solver.ts). */
import { cut as solveCut, force as solveForce, parseKey } from '../core/solver'
import type { Entity, Person, Ref } from '../core/types'
import { ROUTE_MAX } from './consts'
import { grpOf, mName, mNames, refOf, topOf } from './groups'
import { dijkstra, endpoint, jammed, relayPath, trafficBetween } from './route'
import { A, FULL, M, S, T } from './state'
import { computeTree, leafOf, visOf } from './tree'
import { andList, other, pairKey, plural, typeName } from './util'
import type {
  EndP,
  HopM,
  Leg,
  LegStatus,
  Route,
  RouteStatus,
  RouteView,
  TNode,
  TPath,
} from './types'

export const RT = (): Route | null => S.trace.routes.find((r) => r.id === S.trace.active) || null
export const rNum = (rt: Route) => S.trace.routes.indexOf(rt) + 1
export const shownRoutes = () => S.trace.routes.filter((r) => r.show)
export function newRoute(stops: (string | null)[] = [null, null]) {
  const rt: Route = { id: S.trace.nextId++, stops: [...stops], legs: [], leg: 0, show: true }
  S.trace.routes.push(rt)
  S.trace.active = rt.id
  computeRoute(rt)
  return rt
}
export const ensureRoute = () => RT() || newRoute()
export const legStatus = (lg: Leg): LegStatus =>
  !lg.res
    ? 'unset'
    : lg.res.overlap
      ? 'same'
      : lg.res.routes.length
        ? 'traced'
        : lg.res.shared.length || lg.res.relay
          ? 'possible'
          : 'none'
export function routeStatus(rt: Route): RouteStatus {
  const hid = rt.stops.findIndex((id) => id && !refOf(id))
  if (hid >= 0) return { kind: 'hidden', at: hid }
  const st = rt.legs.map(legStatus)
  if (!st.length || st.includes('unset')) return { kind: 'unset' }
  const bad = st.indexOf('none')
  if (bad >= 0) return { kind: 'none', at: bad }
  const pos = st.indexOf('possible')
  return pos >= 0 ? { kind: 'possible', at: pos } : { kind: 'traced' }
}

export function computeRoute(rt: Route) {
  const old = rt.legs || []
  rt.legs = []
  for (let i = 0; i < rt.stops.length - 1; i++) {
    const o = old[i],
      lg: Leg = {
        from: rt.stops[i],
        to: rt.stops[i + 1],
        ri: o && o.from === rt.stops[i] && o.to === rt.stops[i + 1] ? o.ri : 0,
        res: null,
      }
    computeTrace(lg)
    rt.legs.push(lg)
  }
  rt.leg = Math.min(rt.leg || 0, Math.max(0, rt.legs.length - 1))
}
export function computeAllTraces() {
  S.trace.routes.forEach(computeRoute)
}
/** the people Trace's what-if takes out: everyone in each entity taken out, except the stops given (OA-3's rule:
 * taking out a unit keeps anyone who is a stop in their own right) */
export function trDrop(keep: (string | null)[]) {
  if (!S.trace.out.size) return null
  const k = new Set((keep || []).flatMap((id) => (id && endpoint(id) ? endpoint(id)!.people : []))),
    d = new Set<Person>()
  for (const id of S.trace.out) {
    const e = endpoint(id)
    if (e) for (const p of e.people) if (!k.has(p)) d.add(p)
  }
  return d
}
export function computeTrace(lg: Leg) {
  const av = S.trace.avoid,
    F = lg.from ? endpoint(lg.from) : null,
    D = lg.to ? endpoint(lg.to) : null
  if (!F || !D) {
    lg.res = null
    return
  }
  const drop = trDrop([lg.from, lg.to]),
    ban = S.trace.ban
  const src = new Set(F.people),
    dst = new Set(D.people),
    overlap = F.people.some((p) => dst.has(p))
  const direct = new Map<number, { m: number; n: number; shadow: boolean }>()
  for (const p of F.people)
    for (const L of p.adj)
      if (!av.has(L.m) && !jammed(L, ban) && dst.has(other(L, p))) {
        const d = direct.get(L.m) || { m: L.m, n: 0, shadow: false }
        d.n += L.count
        d.shadow ||= L.shadow
        direct.set(L.m, d)
      }
  const shared = [...F.avail].filter((m) => D.avail.has(m) && !av.has(m))
  const routes: TPath[] = [],
    pen = new Map<string, number>()
  if (!overlap)
    for (let i = 0; i < 3; i++) {
      const r = dijkstra(src, dst, { avoid: av, pen, sanctioned: S.trace.sanctioned, drop, ban })
      if (
        !r ||
        routes.some((x) => x.sig === r.sig) ||
        (routes.length && r.hops > routes[0].hops + 3)
      )
        break
      routes.push(r)
      for (const st of r.steps)
        if (st.L) {
          const k = pairKey(st.L)
          pen.set(k, (pen.get(k) || 0) + 2.5)
        }
    }
  let clean =
    overlap || S.trace.sanctioned
      ? null
      : dijkstra(src, dst, { avoid: av, sanctioned: true, drop, ban })
  const cleanIsFastest = !!(clean && routes[0] && clean.sig === routes[0].sig)
  if (cleanIsFastest) clean = null
  const relay = !shared.length && !overlap ? relayPath(F.units, D.units, av) : null
  if (relay)
    for (let i = 1; i < relay.length; i++) {
      const x = relay[i]
      x.usedBy = new Map(x.ms!.map((m) => [m, trafficBetween(relay[i - 1].u, x.u, m)]))
      x.used = [...x.usedBy.values()].reduce((a, b) => a + b, 0)
    }
  const fixes: { u: Entity; m: number }[] = []
  if (!shared.length && !overlap) {
    const score = (u: Entity, m: number) => {
      let n = 0
      for (const p of u.people) for (const L of p.adj) if (L.m === m && L.shadow) n += L.count
      return n * 10 + A.cov[m].units
    }
    const best = (u: Entity, choices: Set<number>) =>
      [...choices]
        .filter((m) => !u.avail!.has(m) && !av.has(m))
        .sort((a, b) => score(u, b) - score(u, a))[0]
    const fu = F.ref.kind === 'person' ? F.ref.unit : F.ref.isUnit ? F.ref : null,
      du = D.ref.kind === 'person' ? D.ref.unit : D.ref.isUnit ? D.ref : null
    if (fu) {
      const m = best(fu, D.avail)
      if (m != null) fixes.push({ u: fu, m })
    }
    if (du) {
      const m = best(du, F.avail)
      if (m != null) fixes.push({ u: du, m })
    }
  }
  lg.res = {
    F,
    D,
    overlap,
    direct: [...direct.values()],
    shared,
    routes,
    clean,
    cleanIsFastest,
    relay,
    fixes,
  }
  const opts: (number | 'clean' | 'direct' | 'relay')[] = [
    ...routes.map((_, i) => i),
    ...(clean ? ['clean' as const] : []),
    ...(shared.length && !direct.size ? ['direct' as const] : []),
    ...(relay ? ['relay' as const] : []),
  ]
  if (!opts.includes(lg.ri as never)) lg.ri = opts.length ? opts[0] : 'none'
}

/* what-if for the simulation: take one allowed medium away (or give one blocked medium back) and re-check each leg */
export const WHATIF = new Map<string, WhatIf>()
export interface WhatIf {
  need: { m: number; at: number }[]
  weak: { m: number }[]
  fix: { m: number; kind: string }[]
  shadowFix: boolean
}
function legKind(from: string | null, to: string | null, avoid: Set<number>, sanct: boolean) {
  const F = endpoint(from),
    D = endpoint(to)
  if (!F || !D) return 'unset'
  const dst = new Set(D.people)
  if (F.people.some((p) => dst.has(p))) return 'same'
  if (
    dijkstra(new Set(F.people), dst, {
      avoid,
      sanctioned: sanct,
      drop: trDrop([from, to]),
      ban: S.trace.ban,
    })
  )
    return 'traced'
  if ([...F.avail].some((m) => D.avail.has(m) && !avoid.has(m))) return 'possible'
  return relayPath(F.units, D.units, avoid) ? 'possible' : 'none'
}
export function whatIf(rt: Route): WhatIf | null {
  const st = routeStatus(rt)
  if (st.kind === 'unset' || st.kind === 'hidden') return null
  const tr = S.trace,
    key =
      rt.stops.join('>') +
      '|' +
      [...tr.avoid].sort().join(',') +
      '|' +
      tr.sanctioned +
      '|' +
      [...tr.out].sort().join(',') +
      '|' +
      [...tr.ban].sort().join(',')
  if (WHATIF.has(key)) return WHATIF.get(key)!
  const sim = (av: Set<number>, sanct = tr.sanctioned): { kind: string; at?: number } => {
    const ks = rt.stops.slice(1).map((to, i) => legKind(rt.stops[i], to, av, sanct)),
      bad = ks.indexOf('none')
    return bad >= 0
      ? { kind: 'none', at: bad }
      : { kind: ks.includes('possible') ? 'possible' : 'traced' }
  }
  const out: WhatIf = { need: [], weak: [], fix: [], shadowFix: false }
  M.mediums.forEach((_, m) => {
    if (tr.avoid.has(m)) {
      if (st.kind === 'none') {
        const r = sim(new Set([...tr.avoid].filter((x) => x !== m)))
        if (r.kind !== 'none') out.fix.push({ m, kind: r.kind })
      }
    } else if (st.kind !== 'none') {
      const r = sim(new Set([...tr.avoid, m]))
      if (r.kind === 'none') out.need.push({ m, at: r.at! })
      else if (st.kind === 'traced' && r.kind === 'possible') out.weak.push({ m })
    }
  })
  if (st.kind === 'none' && tr.sanctioned) out.shadowFix = sim(tr.avoid, false).kind !== 'none'
  WHATIF.set(key, out)
  return out
}

/* ---------- what a leg shows ---------- */
export function routeView(lg: Leg | null | undefined): RouteView | null {
  const r = lg && lg.res
  if (!lg || !r) return null
  const k = lg.ri
  if (k === 'relay' && r.relay)
    return {
      kind: 'relay',
      nodes: r.relay.map((x) => x.u),
      hops: r.relay
        .slice(1)
        .map((x) => ({ ms: x.ms!.map((m) => ({ m, n: x.usedBy!.get(m) || 0 })) })),
    }
  if (k === 'direct' && r.shared.length)
    return {
      kind: 'direct',
      nodes: [r.F.ref, r.D.ref],
      hops: [{ ms: r.shared.map((m) => ({ m })) }],
    }
  const cur = k === 'clean' ? r.clean : typeof k === 'number' ? r.routes[k] : null
  if (cur)
    return {
      kind: 'observed',
      nodes: cur.steps.map((x) => x.p),
      hops: cur.steps.slice(1).map((x) => ({
        ms: x.Ls!.map((L): HopM => ({ m: L.m, n: L.count, shadow: L.shadow, L })),
      })),
    }
  return { kind: r.overlap ? 'overlap' : 'none', nodes: [r.F.ref, r.D.ref], hops: [] }
}
/** a leg as the ring shows it: steps in the same place (a folded unit or formation) are one place */
export interface Place {
  n: TNode
  idx: number[]
}
export interface SegT {
  s: TNode
  t: TNode
  ms: HopM[]
  pos: boolean
}
export function routeSegs(lg: Leg) {
  const v = routeView(lg),
    seq: Place[] = [],
    segs: SegT[] = []
  if (!v) return { v, seq, segs }
  if (!T) computeTree()
  const push = (n: TNode, i: number) => {
    const last = seq[seq.length - 1]
    if (last && last.n === n) last.idx.push(i)
    else seq.push({ n, idx: [i] })
  }
  v.nodes.forEach((x, i) => push(x.kind === 'person' ? leafOf(x) : visOf(x), i))
  if (v.hops.length)
    for (let j = 1; j < seq.length; j++)
      segs.push({
        s: seq[j - 1].n,
        t: seq[j].n,
        ms: v.hops[seq[j].idx[0] - 1].ms,
        pos: v.kind !== 'observed',
      })
  return { v, seq, segs }
}

/* ---------- names ---------- */
export const unitNm = (u: Entity) => u.short || u.name
export const outName = (id: string) => {
  const x = M.people.get(id) || M.ents.get(id)
  return x ? (x.kind === 'person' ? x.name : unitNm(x)) : id
}
export const linkName = (k: string) => {
  const { u, v, m } = parseKey(k),
    a = M.ents.get(u),
    b = M.ents.get(v)
  return `${a ? unitNm(a) : u}–${b ? unitNm(b) : v} on ${mName(m)}`
}
export const availOf = (x: Ref) =>
  x.avail ||
  new Set(
    (x.kind === 'ent' ? x.units : []).filter((u) => u.people.length).flatMap((u) => [...u.avail!])
  )
export const hasTxt = (x: Ref) => {
  const a = availOf(x)
  return a.size ? 'has ' + andList(mNames(a)) : 'is not set up for any channel'
}
export const orList = (a: string[]) =>
  a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' or ' + a[a.length - 1]
export const endName = (id: string | null) =>
  id
    ? (M.people.get(id) || M.ents.get(id) || (FULL && (FULL.people.get(id) || FULL.ents.get(id))))
        ?.name || ''
    : ''
/** a stop whose person or unit is in a group that is filtered out */
export function hiddenStop(id: string | null) {
  if (!id || refOf(id) || !FULL) return null
  const x = FULL.people.get(id) || FULL.ents.get(id),
    g = grpOf(x)
  return x
    ? {
        name: x.name,
        g,
        sub: x.kind === 'person' ? (x.role ? x.role + ' · ' : '') + x.unit.name : typeName(x),
      }
    : null
}
export function endSub(id: string) {
  const p = M.people.get(id)
  if (p) return (p.role ? p.role + ' · ' : '') + p.unit.name + ' · ' + hasTxt(p)
  const e = M.ents.get(id)
  return e
    ? typeName(e) +
        ' · ' +
        plural(e.nPeople, 'person', 'people') +
        '. The route uses whichever member is closest.'
    : ''
}

/* ---------- cut, force or protect a leg (core/solver.ts) ---------- */
export const SOLVE = new Map<
  string,
  {
    F: EndP
    D: EndP
    cut: ReturnType<typeof solveCut>
    force: ReturnType<typeof solveForce> | null
  }
>()
export function solveFor(lg: Leg | undefined) {
  const F = lg && lg.from ? endpoint(lg.from) : null,
    D = lg && lg.to ? endpoint(lg.to) : null
  if (!lg || !F || !D) return null
  const tr = S.trace,
    W = {
      avoid: tr.avoid,
      drop: trDrop([lg.from, lg.to]) || new Set<Person>(),
      ban: tr.ban,
      onPlan: tr.sanctioned,
    }
  const key = [
    lg.from,
    lg.to,
    [...tr.avoid].sort(),
    [...tr.out].sort(),
    [...tr.ban].sort(),
    tr.sanctioned,
    tr.force,
  ].join('#')
  if (!SOLVE.has(key)) {
    if (SOLVE.size > 60) SOLVE.clear()
    SOLVE.set(key, {
      F,
      D,
      cut: solveCut(M, F.people, D.people, W),
      force: tr.force == null ? null : solveForce(M, F.people, D.people, tr.force, W),
    })
  }
  return SOLVE.get(key)!
}
/* can A reach B, and on which channels? Yes or no for any channel and for each channel on its own (every hop on it),
   over the traffic on record, under the rest of the what-if */
export const REACH = new Map<string, { any: TPath | null; only: (TPath | null)[] }>()
export function reachFor(lg: Leg) {
  const tr = S.trace,
    key = [lg.from, lg.to, tr.sanctioned, [...tr.out].sort(), [...tr.ban].sort()].join('#')
  if (!REACH.has(key)) {
    if (REACH.size > 60) REACH.clear()
    const F = endpoint(lg.from)!,
      D = endpoint(lg.to)!,
      src = new Set(F.people),
      dst = new Set(D.people)
    const all = M.mediums.map((_, i) => i),
      opt = { sanctioned: tr.sanctioned, drop: trDrop([lg.from, lg.to]), ban: tr.ban }
    const over = (keep: number[]) =>
      dijkstra(src, dst, { ...opt, avoid: new Set(all.filter((m) => !keep.includes(m))) })
    REACH.set(key, { any: over(all), only: all.map((m) => over([m])) })
  }
  return REACH.get(key)!
}

/* ---------- picking stops ---------- */
export function randomPair(): string[] | null {
  const pool = [...M.people.values()].filter((p) => p.adj.length && A.inMain(p))
  for (let k = 0; k < 60 && pool.length > 1; k++) {
    const a = pool[Math.floor(Math.random() * pool.length)],
      b = pool[Math.floor(Math.random() * pool.length)]
    if (a !== b && topOf(a) !== topOf(b)) return [a.id, b.id]
  }
  return pool.length > 1 ? [pool[0].id, pool[1].id] : null
}
/** the stop a click on the chart sets: the one being picked, else the first empty one, else the last (A with Shift) */
export const pickTarget = (shift: boolean) => {
  const rt = RT(),
    tr = S.trace
  if (tr.pick != null) return tr.pick
  if (!rt || shift) return 0
  const e = rt.stops.findIndex((x) => !x)
  return e >= 0 ? e : rt.stops.length - 1
}
/** open a pair in Trace: its route if it has one already, else a new route (or the active one, when the routes are
 * full), under the what-if given */
export function openPair(
  st: string[],
  w: { avoid?: Iterable<number>; out?: Iterable<string>; sanctioned?: boolean }
) {
  const tr = S.trace,
    had = tr.routes.find(
      (r) => r.stops.length === 2 && r.stops[0] === st[0] && r.stops[1] === st[1]
    )
  tr.avoid = new Set(w.avoid || [])
  tr.out = new Set(w.out || [])
  tr.ban = new Set()
  if (w.sanctioned != null) tr.sanctioned = w.sanctioned
  if (had) tr.active = had.id
  else if (tr.routes.length < ROUTE_MAX) newRoute(st)
  else {
    const rt = RT() || tr.routes[0]
    rt.stops = st
    rt.leg = 0
    tr.active = rt.id
  }
  const rt = RT()
  if (rt) rt.show = true
  tr.pick = null
  tr.edit = null
  computeAllTraces()
}
