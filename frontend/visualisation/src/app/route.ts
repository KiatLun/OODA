/* Route finding for Trace and the Gaps analysis: the fastest chain of people who talk to each other, and the relay the
   channel plan would allow unit to unit. */
import { Heap } from '../core/model'
import { chanKey } from '../core/solver'
import type { Entity, Link, Person } from '../core/types'
import { lcaDepth } from './groups'
import { M } from './state'
import { other, pairKey } from './util'
import type { EndP, RelayHop, TPath, TStep } from './types'

/** drop: people taken out (never passed through); ban: links jammed, "unit|unit|band" (see core/solver.ts) */
export interface RouteOpt {
  avoid: Set<number>
  pen?: Map<string, number> | null
  sanctioned?: boolean
  drop?: Set<Person> | null
  ban?: Set<string> | null
}
const jammed = (L: Link, ban?: Set<string> | null) => !!(ban && ban.size && ban.has(chanKey(L)))
export { jammed }

export function dijkstra(
  src: Set<Person>,
  dst: Set<Person>,
  { avoid, pen, sanctioned, drop, ban }: RouteOpt
): TPath | null {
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
    if (dst.has(u) && !src.has(u)) {
      const steps: TStep[] = []
      for (let x: Person | null = u; x; ) {
        const pv = prev.get(x)
        steps.unshift({ p: x, L: pv ? pv.L : null })
        x = pv ? pv.u : null
      }
      for (const st of steps)
        if (st.L)
          st.Ls = (M.pairLinks.get(pairKey(st.L)) || [st.L])
            .filter((x) => !avoid.has(x.m) && (!sanctioned || !x.shadow) && !jammed(x, ban))
            .sort((a, b) => b.count - a.count)
      return {
        steps,
        hops: steps.length - 1,
        shadow: steps.filter((st) => st.Ls && st.Ls.every((x) => x.shadow)).length,
        sig: steps.map((st) => st.p.id).join('>'),
      }
    }
    for (const L of u.adj) {
      if (avoid.has(L.m) || (sanctioned && L.shadow) || jammed(L, ban)) continue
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

/** a stop: a person, or an entity (whoever in it is closest), with the units it covers and the channels they have */
export function endpoint(id: string | null | undefined): EndP | null {
  if (!id) return null
  const p = M.people.get(id)
  if (p) return { ref: p, people: [p], units: [p.unit], avail: p.avail }
  const e = M.ents.get(id)
  if (!e) return null
  const units = e.units.filter((u) => u.people.length),
    avail = new Set<number>()
  units.forEach((u) => u.avail!.forEach((m) => avail.add(m)))
  return { ref: e, people: units.flatMap((u) => u.people), units, avail }
}

/** the shortest relay the channel plan allows, unit to unit: each hop between two units set up for a channel in common */
export function relayPath(
  src: Entity[],
  dst: Entity[],
  avoid = new Set<number>()
): RelayHop[] | null {
  const ok = (m: number) => !avoid.has(m),
    dset = new Set(dst),
    prev = new Map<Entity, { u: Entity; ms: number[] } | null>(src.map((u) => [u, null])),
    q = [...src]
  const pool = M.units
    .filter((u) => [...u.avail!].some(ok) && u.people.length)
    .sort((a, b) => lcaDepth(b, src[0]) - lcaDepth(a, src[0]))
  for (let i = 0; i < q.length; i++) {
    const u = q[i]
    for (const v of pool) {
      if (prev.has(v)) continue
      const ms = [...u.avail!].filter((x) => ok(x) && v.avail!.has(x))
      if (!ms.length) continue
      prev.set(v, { u, ms })
      if (dset.has(v)) {
        const out: RelayHop[] = []
        for (let x: Entity | null = v; x; ) {
          const pv = prev.get(x)
          out.unshift({ u: x, ms: pv ? pv.ms : null, m: pv ? pv.ms[0] : null })
          x = pv ? pv.u : null
        }
        return out
      }
      q.push(v)
    }
  }
  return null
}
export function trafficBetween(u: Entity, v: Entity, m?: number | null) {
  let n = 0
  for (const p of u.people)
    for (const L of p.adj) if (other(L, p).unit === v && (m == null || L.m === m)) n += L.count
  return n
}
