/* Where things sit in the organisation, and the services (several top-level organisations in one file) the filter
   switches on and off. */
import type { Entity, RawData, Ref } from '../core/types'
import { FULL, GSET, M } from './state'
import type { PlaceRef } from './types'

/** the formations above x, nearest first */
export const chain = (x: Ref): Entity[] => {
  const out: Entity[] = []
  for (let n = x.kind === 'person' ? x.unit : x.parent; n; n = n.parent) out.push(n)
  return out
}
export const crumbs = (x: Ref) =>
  chain(x)
    .reverse()
    .slice(1)
    .map((n) => n.name)
    .join(' › ')
export const mName = (i: number) => M.mediums[i].name
export const mNames = (set: Iterable<number>) => [...set].sort((a, b) => a - b).map(mName)
/** a formation's own HQ: the unit in it typed "hq" (the data's, or the one the model made), if it has one */
export const hqOf = (f: Entity): Entity | null =>
  f.kids.find((k) => k.type === 'hq' && k.isUnit) || null
/** the HQ x reports to: the HQ of the formation it is in (for an HQ, of the formation above), or the nearest HQ above
 * when that formation has none; a person, as their unit does. Null at the top */
export function reportsTo(x: Ref): Entity | null {
  const u = x.kind === 'person' ? x.unit : x
  let n = u.parent
  if (n && u.type === 'hq' && u.isUnit) n = n.parent
  for (; n; n = n.parent) {
    const h = n.kids.find((k) => k !== u && k.type === 'hq' && k.isUnit)
    if (h) return h
  }
  return null
}
export const topOf = (x: Ref): Entity => {
  let n = x.kind === 'person' ? x.unit : x
  while (n.parent && n.parent !== M.root) n = n.parent
  return n
}

export { findGroups } from './levels'
/** the service x is in, if any */
export const grpOf = (x: PlaceRef | null | undefined): Entity | null => {
  if (!x) return null
  for (
    let n: Entity | null = x.kind === 'person' || x.kind === 'rest' ? x.unit : x;
    n;
    n = n.parent
  )
    if (GSET.has(n.id)) return n
  return null
}
export const gName = (g: Entity | null | undefined) => (g ? g.name : '')
export const gShort = (g: Entity | null | undefined) => (g ? g.short || g.name : '')
export const gAbbr = (g: Entity | null | undefined) =>
  g ? g.short || (g.name.length <= 12 ? g.name : g.name.split(/\s+/)[0]) : ''

/** keep only the chosen groups: entities under them, their people, and messages with both ends kept */
export function scopeRaw(raw: RawData, keep: Set<string>): RawData {
  const ents = Array.isArray(raw.entities) ? raw.entities : []
  const par = new Map(
    ents
      .filter((e) => e && e.id != null)
      .map((e) => [String(e.id), e.parent == null || e.parent === '' ? null : String(e.parent)])
  )
  const memo = new Map<string, string | null>()
  const gOf = (id: string) => {
    if (memo.has(id)) return memo.get(id)!
    let g: string | null = null,
      n: string | null = id,
      k = 0
    while (n != null && k++ < 64) {
      if (GSET.has(n)) {
        g = n
        break
      }
      n = par.get(n) ?? null
    }
    memo.set(id, g)
    return g
  }
  const inE = (id: string) => {
    const g = gOf(id)
    return g === null || keep.has(g)
  }
  const entities = ents.filter((e) => e && e.id != null && inE(String(e.id)))
  type Loose = Record<string, unknown>
  const people = (Array.isArray(raw.people) ? raw.people : []).filter((p) => {
    if (!p || p.id == null) return false
    const q = p as unknown as Loose,
      u = String(q.unit ?? q.team ?? q.entity ?? '')
    return !par.has(u) || inE(u)
  })
  const pid = new Set(people.map((p) => String(p.id)))
  const ok = (id: unknown) =>
    id != null && (pid.has(String(id)) || (par.has(String(id)) && inE(String(id))))
  const comms = (Array.isArray(raw.comms) ? raw.comms : []).filter((c) => {
    const q = c as unknown as Loose
    return c && ok(q.source ?? q.from) && ok(q.target ?? q.to)
  })
  return {
    meta: raw.meta,
    mediums: FULL!.mediums.map((m) => ({
      id: m.id,
      name: m.name,
      color: m.color ?? undefined,
      range: m.range,
    })),
    entities,
    people,
    comms,
  }
}
/** the depth of the lowest formation a and b share */
export const lcaDepth = (a: Entity, b: Entity) => {
  const s = new Set<Entity>()
  for (let n: Entity | null = a; n; n = n.parent) s.add(n)
  for (let n: Entity | null = b; n; n = n.parent) if (s.has(n)) return n.depth
  return 0
}

/** a person or entity by id, in the model the lens works on */
export const refOf = (id: string | null | undefined): Ref | null =>
  id ? M.people.get(id) || M.ents.get(id) || null : null
