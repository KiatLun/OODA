/* What the page finds in the network, once per model: channel coverage, off-plan traffic, units with no planned
   channel to their HQ, islands and silent people, single points of failure, the one change that closes the most and
   ready-made trace examples. */
import type { Entity, Person } from '../core/types'
import { gapUnits } from './gaps'
import { reportsTo, topOf } from './groups'
import { dijkstra, relayPath } from './route'
import { M } from './state'
import { STOP_MAX } from './consts'
import { other } from './util'
import type {
  Analysis,
  CutItem,
  Example,
  FixItem,
  GapItem,
  GateItem,
  HqItem,
  IslandItem,
  ShadowItem,
} from './types'

export function analyze(): Analysis {
  const total = { msgs: 0, shadow: 0 }
  const staffed = M.units.filter((u) => u.people.length)
  const cov = M.mediums.map(() => ({ units: 0, msgs: 0, shadow: 0 }))
  for (const u of staffed) for (const m of u.avail!) cov[m].units++
  for (const L of M.links) {
    cov[L.m].msgs += L.count
    total.msgs += L.count
    if (L.shadow) {
      cov[L.m].shadow += L.count
      total.shadow += L.count
    }
  }
  const sg = new Map<string, ShadowItem>()
  for (const L of M.links) {
    if (!L.shadow) continue
    let u = L.a.unit,
      v = L.b.unit
    if (u.id > v.id) [u, v] = [v, u]
    const k = u.id + '|' + v.id + '|' + L.m
    let g = sg.get(k)
    if (!g)
      sg.set(
        k,
        (g = {
          kind: 'shadow',
          u,
          v,
          m: L.m,
          msgs: 0,
          links: [],
          people: new Set(),
          lacking: new Set(),
          common: [],
          forced: false,
        })
      )
    g.msgs += L.count
    g.links.push(L)
    g.people.add(L.a)
    g.people.add(L.b)
    if (L.lackA) g.lacking.add(L.a.unit)
    if (L.lackB) g.lacking.add(L.b.unit)
  }
  const shadow = [...sg.values()]
  for (const g of shadow) {
    g.common = [...g.u.avail!].filter((m) => g.v.avail!.has(m))
    g.forced = !g.common.length && g.u !== g.v
  }
  shadow.sort((a, b) => +b.forced - +a.forced || b.msgs - a.msgs)
  const vertical: HqItem[] = []
  for (const u of staffed) {
    const h = reportsTo(u)
    u.reports = h
    if (!h || !h.people.length || [...u.avail!].some((m) => h.avail!.has(m))) continue
    const used = new Map<number, number>()
    let msgs = 0
    for (const p of u.people)
      for (const L of p.adj)
        if (other(L, p).unit === h) {
          msgs += L.count
          used.set(L.m, (used.get(L.m) || 0) + L.count)
        }
    // the gap is in the plan. Whether the unit still reaches its HQ is a question for the traffic: directly (used,
    // off-plan), through other units (route), or not at all. Only then is the plan's own relay worth a mention
    const route = used.size
      ? null
      : dijkstra(new Set(u.people), new Set(h.people), { avoid: new Set() })
    const via = route
      ? [...new Set(route.steps.slice(1, -1).map((s) => s.p.unit))].filter(
          (x) => x !== u && x !== h
        )
      : []
    vertical.push({
      kind: 'hq',
      u,
      h,
      msgs,
      used,
      route,
      via,
      relay: used.size || route ? null : relayPath([u], [h]),
    })
  }
  const gateways: GateItem[] = [],
    quiet: Person[] = []
  for (const u of staffed) {
    const ext = new Map<Person, number>()
    let active = 0
    for (const p of u.people) {
      if (p.adj.length) active++
      else quiet.push(p)
      for (const L of p.adj) if (other(L, p).unit !== u) ext.set(p, (ext.get(p) || 0) + L.count)
    }
    u.extPeople = ext.size
    if (ext.size === 1 && active >= 3) {
      const [p] = ext.keys()
      gateways.push({ kind: 'gate', u, p, msgs: ext.get(p)! })
    }
  }
  const ppl = [...M.people.values()],
    N = ppl.length,
    idx = new Map(ppl.map((p, i) => [p, i]))
  const nb = ppl.map((p) => [...new Set(p.adj.map((L) => idx.get(other(L, p))!))])
  const comp = new Int32Array(N).fill(-1),
    comps: number[][] = []
  for (let s = 0; s < N; s++) {
    if (comp[s] >= 0 || !nb[s].length) continue
    const c = comps.length,
      mem = [s]
    comp[s] = c
    for (let i = 0; i < mem.length; i++)
      for (const w of nb[mem[i]])
        if (comp[w] < 0) {
          comp[w] = c
          mem.push(w)
        }
    comps.push(mem)
  }
  let main = 0
  comps.forEach((c, i) => {
    if (c.length > comps[main].length) main = i
  })
  const islands: IslandItem[] = comps
    .filter((_, i) => i !== main)
    .map((mem) => {
      const ps = mem.map((i) => ppl[i])
      return {
        kind: 'island' as const,
        people: ps,
        units: [...new Set(ps.map((p) => p.unit))],
        hqs: [],
      }
    })
    .sort((a, b) => b.people.length - a.people.length)
  if (quiet.length)
    islands.push({
      kind: 'quiet',
      people: quiet,
      units: [...new Set(quiet.map((p) => p.unit))],
      hqs: [],
    })
  // articulation points (iterative Tarjan) and what each one would cut off
  const disc = new Int32Array(N).fill(-1),
    low = new Int32Array(N),
    par = new Int32Array(N).fill(-1),
    isAP = new Uint8Array(N)
  let time = 0
  for (let s = 0; s < N; s++) {
    if (disc[s] >= 0 || !nb[s].length) continue
    disc[s] = low[s] = time++
    let kids = 0
    const st: [number, number][] = [[s, 0]]
    while (st.length) {
      const top = st[st.length - 1],
        v = top[0]
      if (top[1] < nb[v].length) {
        const w = nb[v][top[1]++]
        if (disc[w] < 0) {
          par[w] = v
          disc[w] = low[w] = time++
          if (v === s) kids++
          st.push([w, 0])
        } else if (w !== par[v]) low[v] = Math.min(low[v], disc[w])
      } else {
        st.pop()
        const p = par[v]
        if (p >= 0) {
          low[p] = Math.min(low[p], low[v])
          if (p !== s && low[v] >= disc[p]) isAP[p] = 1
        }
      }
    }
    if (kids > 1) isAP[s] = 1
  }
  const cut: CutItem[] = []
  for (let v = 0; v < N; v++) {
    if (!isAP[v]) continue
    const seenB = new Uint8Array(N)
    seenB[v] = 1
    const pieces: number[][] = []
    for (const w of nb[v]) {
      if (seenB[w]) continue
      const q = [w]
      seenB[w] = 1
      for (let i = 0; i < q.length; i++)
        for (const x of nb[q[i]])
          if (!seenB[x]) {
            seenB[x] = 1
            q.push(x)
          }
      pieces.push(q)
    }
    pieces.sort((a, b) => b.length - a.length)
    const lostIdx = pieces.slice(1).flat()
    if (lostIdx.length >= 2) {
      const lostP = lostIdx.map((i) => ppl[i])
      cut.push({
        kind: 'cut',
        p: ppl[v],
        lost: lostP,
        units: [...new Set(lostP.map((p) => p.unit))],
      })
    }
  }
  cut.sort((a, b) => b.lost.length - a.lost.length)
  const spof = [...cut, ...gateways.filter((g) => !cut.some((c) => c.p === g.p))]
  // provisioning options: one (unit, medium) change and what it would close
  const fx = new Map<string, FixItem>()
  const bump = (u: Entity, m: number, hq: number, msgs: number, item: HqItem | ShadowItem) => {
    if (u.avail!.has(m)) return
    const k = u.id + '|' + m
    let f = fx.get(k)
    if (!f) fx.set(k, (f = { kind: 'fix', u, m, hq: 0, msgs: 0, items: [] }))
    f.hq += hq
    f.msgs += msgs
    f.items.push(item)
  }
  for (const g of vertical) {
    for (const m of g.h.avail!) bump(g.u, m, 1, 0, g)
    for (const m of g.u.avail!) bump(g.h, m, 1, 0, g)
  }
  for (const g of shadow)
    if (g.lacking.size === 1) {
      const [u] = g.lacking
      bump(u, g.m, 0, g.msgs, g)
    }
  const fixes: FixItem[] = [],
    covered = new Set<HqItem | ShadowItem>(),
    cands = [...fx.values()]
  while (fixes.length < 6) {
    let best: FixItem | null = null
    for (const c of cands) {
      let hq = 0,
        msgs = 0
      for (const it of c.items)
        if (!covered.has(it)) {
          if (it.kind === 'hq') hq++
          else msgs += it.msgs
        }
      if ((hq || msgs) && (!best || hq > best.hq || (hq === best.hq && msgs > best.msgs)))
        best = { ...c, hq, msgs, src: c }
    }
    if (!best) break
    fixes.push(best)
    best.src!.items.forEach((it) => covered.add(it))
    cands.splice(cands.indexOf(best.src!), 1)
  }
  // the gaps: where one part of the organisation cannot reach another at all, on any channel, off-plan included.
  // A group that talks only among itself, people with no recorded traffic (each with the HQs they cannot reach), and a
  // unit with no route to its HQ that those do not already cover
  const lost = new Set(islands.flatMap((g) => g.people))
  for (const g of islands)
    g.hqs = [
      ...new Set(
        (g.kind === 'island' ? g.units : g.people.map((p) => p.unit))
          .map((u) => u.reports)
          .filter((h): h is Entity => !!(h && h.people.length && !g.units.includes(h)))
      ),
    ]
  const gaps: (IslandItem | HqItem)[] = [
    ...islands,
    ...vertical.filter((g) => !g.used.size && !g.route && !g.u.people.every((p) => lost.has(p))),
  ]
  // connected, but worth a look (not gaps): off-plan links, units with no planned channel to their HQ that reach it
  // anyway, and single points of failure
  const linked = vertical.filter((g) => g.used.size || g.route)
  // flags for badges and inspector: the gaps (flags, pflags and entFlag give the ▲ of the Gaps lens)
  const flags = new Map<Entity, GapItem[]>(),
    pflags = new Map<Person, GapItem[]>()
  const flag = <K>(m: Map<K, GapItem[]>, k: K, it: GapItem) => {
    if (!m.has(k)) m.set(k, [])
    if (!m.get(k)!.includes(it)) m.get(k)!.push(it)
  }
  for (const g of gaps) {
    gapUnits(g).forEach((u) => flag(flags, u, g))
    // and the people, for a unit shown person by person (the People level): everyone at either end of its missing
    // links (the group cut off or the silent people, and the HQs they cannot reach; a unit and its HQ)
    ;(g.kind === 'hq'
      ? gapUnits(g).flatMap((u) => u.people)
      : [...g.people, ...g.hqs.flatMap((h) => h.people)]
    ).forEach((p) => flag(pflags, p, g))
  }
  const entFlag = new Map<Entity, number>()
  for (const u of flags.keys())
    for (let n = u.parent; n; n = n.parent) entFlag.set(n, (entFlag.get(n) || 0) + 1)
  // ready-made trace examples, found in whatever data is loaded
  const inMain = (p: Person) => comps.length > 0 && comp[idx.get(p)!] === main
  const firstActive = (u: Entity) => u.people.find((p) => p.adj.length && inMain(p)) || null
  const examples: Example[] = [],
    demo = M.meta.demoTrace as { from?: unknown; to?: unknown; stops?: unknown } | undefined
  let e1 =
    demo && M.people.has(String(demo.from)) && M.people.has(String(demo.to))
      ? { from: String(demo.from), to: String(demo.to) }
      : null
  if (!e1) {
    outer: for (const u of staffed)
      for (const v of staffed) {
        if (u === v || topOf(u) === topOf(v) || [...u.avail!].some((m) => v.avail!.has(m))) continue
        const a = firstActive(u),
          b = firstActive(v)
        if (a && b) {
          e1 = { from: a.id, to: b.id }
          break outer
        }
      }
  }
  if (e1) {
    examples.push({ label: 'No planned channel in common', stops: [e1.from, e1.to] })
    const a = M.people.get(e1.from)!,
      c = M.people.get(e1.to)!
    const mid = ppl
      .filter(
        (p) =>
          p.adj.length &&
          inMain(p) &&
          p.unit.type !== 'hq' &&
          topOf(p) !== topOf(a) &&
          topOf(p) !== topOf(c) &&
          ![...p.avail].some((m) => a.avail.has(m))
      )
      .sort((x, y) => y.unit.nPeople - x.unit.nPeople)[0]
    if (mid) examples.unshift({ label: 'Three stops', stops: [a.id, mid.id, c.id] })
  }
  const dstops =
    demo && Array.isArray(demo.stops)
      ? demo.stops
          .map(String)
          .filter((id) => M.people.has(id) || M.ents.has(id))
          .slice(0, STOP_MAX)
      : []
  if (dstops.length > 1) examples.unshift({ label: 'Demo route', stops: dstops })
  const far = e1 ? M.people.get(e1.to)! : null
  if (cut[0]) {
    const c = cut[0],
      a = c.lost.find((p) => p.adj.length)
    const avoidTop = new Set([topOf(c.p), far ? topOf(far) : null])
    const b =
      ppl.find(
        (p) =>
          p.adj.length &&
          inMain(p) &&
          p.unit.type !== 'hq' &&
          !avoidTop.has(topOf(p)) &&
          !c.lost.includes(p) &&
          p !== c.p
      ) || (far && !c.lost.includes(far) && far !== c.p ? far : null)
    if (a && b) examples.push({ label: 'Through a single gatekeeper', stops: [a.id, b.id] })
  }
  const isl = islands.find((i) => i.kind === 'island')
  if (isl) {
    const a = isl.people.find((p) => p.adj.length),
      b = far || ppl.find((p) => p.adj.length && inMain(p))
    if (a && b) examples.push({ label: 'From an isolated team', stops: [a.id, b.id] })
  }
  return {
    total,
    cov,
    staffed,
    gaps,
    shadow,
    vertical: linked,
    spof,
    cut,
    gateways,
    islands,
    quiet,
    fixes,
    flags,
    pflags,
    entFlag,
    examples,
    inMain,
  }
}
