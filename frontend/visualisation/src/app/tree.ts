/* The ring's tree: which places the ring shows at the Detail level, and the places a person or entity sits in. */
import type { Entity, Person, Ref } from '../core/types'
import { chain } from './groups'
import { computeOoda, ooRef } from './ooda'
import { HN, M, S, setT, T } from './state'
import { plural } from './util'
import type { PlaceRef, RestRef, TNode } from './types'

export const isOpen = (e: Entity) => {
  if (S.closed.has(e.id)) return false
  if (S.autoOpen.has(e.id) || S.open.has(e.id)) return true
  if (S.base === 'person') return true
  if (S.base === 'unit') return !e.isUnit
  return !e.isUnit && e.depth < (+S.base || 1) + M.goff
}
/* Units opened only to reveal someone (a route, a selection, a broker) show that person plus one "N others" node, so the
   ring keeps its shape. Units opened by the user or the People level open fully.
   The Frame tab's DADR frame shows only the frame on the ring: what was put on it, whatever the Detail level and the
   Services filter show in the other tabs */
export const frameRing = () => S.lens === 'ooda' && S.fkind === 'dadr' && !!S.ooda

/* the frame on its own: every entity on it and every unit on the way (◇ on the board) as a place of its own, under the
   formations above them, and nothing else. A unit that is a place and also holds a person on the frame shows that
   person, plus one place for the others in it (named after the unit, as the board names it) */
function computeFrameTree() {
  const R = computeOoda(),
    places = new Set<Ref>(),
    need = new Set<Ref>()
  S.ooda.stages.forEach((a) =>
    a.forEach((id) => {
      const x = ooRef(id)
      if (x) places.add(x)
    })
  )
  for (const d of R.dias.values()) if (d.ent) places.add(d.ent)
  for (const x of places) for (const n of chain(x)) need.add(n)
  const vis = new Map<string, TNode>(),
    rest = new Map<string, TNode>()
  const mkN = (e: Ref): TNode => {
    const n: TNode = { id: e.id, ref: e }
    vis.set(e.id, n)
    if (e.kind === 'person' || (places.has(e) && !need.has(e))) return n
    if (e.kids.length) n.kids = e.kids.filter((k) => places.has(k) || need.has(k)).map(mkN)
    else {
      n.kids = e.people.filter((p) => places.has(p)).map(mkN)
      const others = e.people.filter((p) => !places.has(p))
      if (places.has(e) && others.length) {
        const ref: RestRef = {
          kind: 'rest',
          frame: true,
          id: e.id + '::rest',
          name: e.name,
          short: e.short,
          unit: e,
          parent: e,
          people: others,
          avail: e.avail!,
          nPeople: others.length,
        }
        const r: TNode = { id: ref.id, ref }
        vis.set(r.id, r)
        rest.set(e.id, r)
        n.kids.push(r)
      }
    }
    if (!n.kids.length) delete n.kids
    return n
  }
  setT({ root: mkN(M.root), vis, rest })
}
export function computeTree() {
  if (frameRing()) {
    computeFrameTree()
    return
  }
  const vis = new Map<string, TNode>(),
    rest = new Map<string, TNode>(),
    fp = S.focusPeople
  const mkN = (e: Ref): TNode => {
    const n: TNode = { id: e.id, ref: e }
    vis.set(e.id, n)
    if (e.kind === 'person' || !(e === M.root || isOpen(e))) return n
    if (e.kids.length) {
      n.kids = e.kids.map(mkN)
      return n
    }
    if (!e.people.length) return n
    if (S.base === 'person' || S.open.has(e.id) || !fp.size) {
      n.kids = e.people.map(mkN)
      return n
    }
    const others = e.people.filter((p) => !fp.has(p))
    n.kids = e.people.filter((p) => fp.has(p)).map(mkN)
    if (others.length) {
      const ref: RestRef = {
        kind: 'rest',
        id: e.id + '::rest',
        name: plural(others.length, 'other'),
        unit: e,
        parent: e,
        people: others,
        avail: e.avail!,
        nPeople: others.length,
      }
      const r: TNode = { id: ref.id, ref }
      vis.set(r.id, r)
      rest.set(e.id, r)
      n.kids.push(r)
    }
    if (!n.kids.length) delete n.kids
    return n
  }
  setT({ root: mkN(M.root), vis, rest })
}
/** the place a person sits in on the ring: their own, the rest of their unit, or the nearest formation shown */
export const leafOf = (p: Person): TNode => {
  const v = T.vis.get(p.id) || T.rest.get(p.unit.id)
  if (v) return v
  for (let n: Entity | null = p.unit; n; n = n.parent) {
    const x = T.vis.get(n.id)
    if (x) return x
  }
  return T.root
}
export const visOf = (x: Ref): TNode =>
  x.kind === 'person' ? leafOf(x) : T.vis.get(x.id) || (x.parent ? visOf(x.parent) : T.root)
export const leavesUnder = (x: Ref): string[] => {
  if (x.kind === 'person') return [leafOf(x).id]
  const n = visOf(x),
    h = HN.get(n.id)
  return h ? h.leaves().map((l) => l.data.id) : []
}
export const nm = (r: PlaceRef) =>
  r.kind === 'rest'
    ? r.frame
      ? `${r.name} (its ${plural(r.people.length, 'other person', 'other people')})`
      : r.name + ' in ' + r.unit.name
    : r.name
export const realRef = (r: PlaceRef): Ref => (r.kind === 'rest' ? r.unit : r)
/** a place of its own on the ring: every group above it open (for a person, their unit too) */
export const ownPlace = (x: Ref) => chain(x).every((n) => n === M.root || isOpen(n))
/** open the ring down to x, as the user asked: kept in every lens until the Detail level changes */
export function openTo(x: Ref) {
  for (const n of chain(x))
    if (n !== M.root) {
      S.closed.delete(n.id)
      S.open.add(n.id)
    }
}
