/* The Gaps lens' lists and the ends of its dotted lines, and what each lens wants lit and named on the ring. */
import type { Entity, Person, Ref } from '../core/types'
import { GAP_LINES } from './consts'
import { chain, refOf } from './groups'
import { ooCount, ooRef } from './ooda'
import { A, FOCUS, G, M, OO_RES, S, T, setFocus } from './state'
import { routeView, shownRoutes } from './trace'
import { leavesUnder, visOf } from './tree'
import type { GapCat, GapItem, HNode, TNode } from './types'

const listOf = (cat: GapCat): GapItem[] =>
  cat === 'gap'
    ? A.gaps
    : cat === 'shadow'
      ? A.shadow
      : cat === 'hq'
        ? A.vertical
        : cat === 'spof'
          ? A.spof
          : A.fixes
/** 'gap': the real gaps; 'shadow', 'hq' and 'spof': connected, but worth a look; 'fix': one change that closes the most */
export function gapItems(cat: GapCat): GapItem[] {
  const list = listOf(cat)
  if (!S.gaps.filter) return list
  const f = M.people.get(S.gaps.filter) || M.ents.get(S.gaps.filter)
  if (!f) return list
  const inside = (u: Entity) =>
    f.kind === 'person' ? u === f.unit : u === f || chain(u).includes(f)
  const hasP = (it: GapItem) => {
    if (f.kind !== 'person') return false
    if ('p' in it && it.p === f) return true
    if ('people' in it) return Array.isArray(it.people) ? it.people.includes(f) : it.people.has(f)
    return false
  }
  return list.filter((it) => gapUnits(it).some(inside) || hasP(it))
}
export const gapUnits = (it: GapItem): Entity[] =>
  it.kind === 'shadow'
    ? [it.u, it.v]
    : it.kind === 'hq'
      ? [it.u, it.h]
      : it.kind === 'cut'
        ? [it.p.unit, ...it.units]
        : it.kind === 'gate'
          ? [it.u]
          : it.kind === 'fix'
            ? [it.u, ...it.items.flatMap(gapUnits)]
            : [...it.units, ...it.hqs]
/** a gap's missing links, each drawn as a dotted red line with ▲ at both ends: a group cut off to its HQ, a person with no
 * traffic to the HQ of their unit (else to the rest of their unit), a unit to its HQ */
export const gapEnds = (g: GapItem): [Ref, Ref][] =>
  g.kind === 'island'
    ? g.units.filter((u) => g.hqs.includes(u.reports!)).map((u) => [u, u.reports!])
    : g.kind === 'quiet'
      ? g.people.map((p): [Ref, Ref] => [
          p,
          g.hqs.includes(p.unit.reports!) ? p.unit.reports! : p.unit,
        ])
      : g.kind === 'hq'
        ? [[g.u, g.h]]
        : []
/** the gaps drawn on the ring: every one listed in the panel while their lines stay few enough to read, else the one
 * picked. None while something connected (worth a look) is picked: that is drawn on its own */
export function gapsDrawn(): GapItem[] {
  const it = currentGap()
  if (it && !(A.gaps as GapItem[]).includes(it)) return []
  const list = gapItems('gap')
  return list.reduce((k, g) => k + gapEnds(g).length, 0) <= GAP_LINES ? list : it ? [it] : []
}
/** where an end of a missing link sits on the ring: its own place (a unit shown person by person: the unit itself, so the
 * line runs between the two groups, not between two of their people); for a person's own unit, the rest of that unit */
export function gapEndVis(x: Ref, from: Ref): TNode {
  const rest =
    x.kind !== 'person' && from && from.kind === 'person' && from.unit === x
      ? T.rest.get(x.id)
      : null
  return rest || visOf(x)
}
export function currentGap(): GapItem | null {
  const s = S.gaps.sel
  if (!s) return null
  return (s.cat === 'fix' ? A.fixes : gapItems(s.cat))[s.i] || null
}
/** where an item sits in the Gaps lens: its list ('gap' for the gaps, the others for what is worth a look) and index */
export const gapLoc = (g: GapItem): { c: GapCat; i: number } | null => {
  for (const [c, list] of [
    ['gap', A.gaps],
    ['shadow', A.shadow],
    ['hq', A.vertical],
    ['spof', A.spof],
  ] as [GapCat, GapItem[]][]) {
    const i = list.indexOf(g)
    if (i >= 0) return { c, i }
  }
  return null
}
/** a real gap (no route at all), not something connected but worth a look; an HqItem can be either */
export const isGap = (g: GapItem): boolean => (A.gaps as GapItem[]).includes(g)

/* The ring shows the places of the Detail level, and those the user opened (S.open), in every lens alike: nothing opens
   on its own, so a level looks the same in Explore, Trace, Gaps and DADR. What a lens is about (a selection, a route, a
   gap, the frame) is lit on the place that holds it, and its people are marked, so they get room and a name whenever
   the level, or a unit the user opened, shows them. Each lens can open the ring down to its item when asked (openTo) */
export function computeAutoOpen() {
  const people = new Set<Person>(),
    mark = (x: Ref | null | undefined) => {
      if (x && x.kind === 'person') people.add(x)
    }
  if (S.lens === 'explore' && S.sel) mark(M.people.get(S.sel))
  if (S.lens === 'trace')
    for (const rt of shownRoutes()) {
      rt.stops.forEach((id) => mark(refOf(id)))
      for (const lg of rt.legs) {
        const v = routeView(lg)
        if (v) v.nodes.forEach(mark)
      }
    }
  if (S.lens === 'gaps') {
    for (const x of gapsDrawn()) gapEnds(x).flat().forEach(mark)
    const it = currentGap()
    if (it) {
      if ('p' in it) mark(it.p)
      if (it.kind === 'quiet') it.people.forEach(mark)
    }
  }
  if (S.lens === 'ooda') S.ooda.stages.forEach((a) => a.forEach((id) => mark(ooRef(id))))
  S.focusPeople = people
  return new Set<string>()
}
/** a place carrying a gap's ▲ in the Gaps lens: one that holds an end of a dotted line. None while something connected
 * (worth a look) is picked: that is shown on its own */
export function gapMarked(n: HNode) {
  if (S.lens !== 'gaps' || !A) return false
  const it = currentGap(),
    ref = n.data.ref
  if ((it && !isGap(it)) || ref.kind === 'rest') return false
  return !!(ref.kind === 'person'
    ? A.pflags.get(ref)?.length
    : ref.isUnit
      ? A.flags.get(ref)?.length
      : A.entFlag.get(ref))
}
export function computeFocus() {
  const F = { leaves: new Set<string>(), named: new Set<string>(), active: false }
  const addX = (x: Ref | null | undefined) => {
    if (x) leavesUnder(x).forEach((id) => F.leaves.add(id))
  }
  if (S.lens === 'explore' && S.sel) {
    const x = M.people.get(S.sel) || M.ents.get(S.sel)
    if (x) leavesUnder(x).forEach((id) => F.leaves.add(id))
  }
  if (S.lens === 'trace')
    for (const rt of shownRoutes()) {
      F.active = true
      rt.stops.forEach((id) => addX(refOf(id)))
      for (const lg of rt.legs) {
        const v = routeView(lg)
        if (v) v.nodes.forEach(addX)
      }
    }
  if (S.lens === 'ooda' && OO_RES && ooCount()) {
    F.active = true
    S.ooda.stages.forEach((a) => a.forEach((id) => addX(ooRef(id))))
    for (const tr of OO_RES.trans)
      for (const rt of tr.routes) if (rt.r) rt.r.steps.forEach((st) => addX(st.p))
  }
  if (S.lens === 'gaps') {
    const it = currentGap(),
      ends = gapsDrawn().flatMap(gapEnds).flat()
    // both ends of every dotted line are always named; the picked gap's places are also lit (FOCUS.leaves)
    for (const x of ends) leavesUnder(x).forEach((id) => F.named.add(id))
    if (G) for (const l of G.leaves) if (gapMarked(l)) F.named.add(l.data.id)
    if (it) {
      F.active = true
      gapUnits(it).forEach(addX)
      if ('p' in it) addX(it.p)
      if (it.kind === 'quiet') it.people.forEach(addX)
    } else if (S.gaps.filter) {
      F.active = true
      addX(M.people.get(S.gaps.filter) || M.ents.get(S.gaps.filter))
      ends.forEach(addX)
    }
  }
  setFocus(F)
  return FOCUS
}
