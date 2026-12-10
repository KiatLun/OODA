/* Tooltips on the ring and the board: lines of text, never markup. */
import type { PointerEvent as RPointerEvent } from 'react'
import { OO } from './consts'
import { crumbs, mName, mNames } from './groups'
import { OO_RES, A, M, S, VE, useTip, type TipLine } from './state'
import { rNum, routeSegs, shownRoutes } from './trace'
import { leafOf, nm, visOf } from './tree'
import { tracksOn } from './layout'
import { ooRef } from './ooda'
import { andList, plural, typeName } from './util'
import type { HNode, PlaceRef, VEdge } from './types'
import type { Ref } from '../core/types'

type Ev = { clientX: number; clientY: number } | RPointerEvent<Element> | PointerEvent | MouseEvent
export const tipShow = (ev: Ev, lines: TipLine[], at: 'fig' | 'board' = 'fig') =>
  useTip.setState({ lines, x: ev.clientX, y: ev.clientY, at })
export const tipMove = (ev: Ev) => {
  if (useTip.getState().lines) useTip.setState({ x: ev.clientX, y: ev.clientY })
}
export const tipHide = () => {
  if (useTip.getState().lines) useTip.setState({ lines: null })
}

/** a tooltip's lines: the first in bold, then plain, muted (tp), warning or hint lines */
export function lines() {
  const out: TipLine[] = []
  const b = {
    out,
    strong(text: string) {
      out.push({ tag: 'strong', text })
      return b
    },
    div(cls: string | null, text: string) {
      out.push({ tag: 'div', cls: cls || undefined, text })
      return b
    },
  }
  return b
}

export const availText = (ref: Ref) => {
  if (ref.kind === 'person' || ref.isUnit)
    return ref.avail!.size ? 'Has ' + andList(mNames(ref.avail!)) : 'Not set up for any channel'
  return (
    M.mediums
      .map((m, k) =>
        ref.cov![k]
          ? `${m.name} in ${Math.round(ref.cov![k] * ref.staffed!)} of ${ref.staffed} units`
          : null
      )
      .filter(Boolean)
      .join(' · ') || 'Not set up for any channel'
  )
}
const nameChain = (xs: Ref[]) =>
  (xs.length > 5
    ? [...xs.slice(0, 2).map((x) => x.name), '…', ...xs.slice(-2).map((x) => x.name)]
    : xs.map((x) => x.name)
  ).join(' → ')
export { nameChain }

export function leafTip(n: HNode): TipLine[] {
  const ref: PlaceRef = n.data.ref,
    t = lines()
  if (ref.kind === 'rest') {
    t.strong(nm(ref))
    t.div('tp', crumbs(ref.unit) ? crumbs(ref.unit) + ' › ' + ref.unit.name : ref.unit.name)
    if (tracksOn()) t.div(null, availText(ref.unit))
    t.div('hint', 'Double-click to show them all')
    return t.out
  }
  t.strong(ref.name)
  const path = crumbs(ref)
  if (path) t.div('tp', path)
  t.div(
    null,
    ref.kind === 'person'
      ? ref.role || 'Person'
      : typeName(ref) +
          ' · ' +
          plural(ref.nPeople, 'person', 'people') +
          (ref.isUnit ? '' : ' in ' + plural(ref.units.length, 'unit'))
  )
  if (tracksOn()) t.div(null, availText(ref))
  let ext = 0,
    partners = 0
  for (const e of VE)
    if (e.s === n.data || e.t === n.data) {
      ext += e.count
      partners++
    }
  t.div('tp', `${plural(ext, 'message')} over ${plural(partners, 'link')} on screen`)
  // a folded place on a route: who inside it carries the message
  if (S.lens === 'trace')
    for (const rt of shownRoutes()) {
      const xs: Ref[] = []
      for (const lg of rt.legs) {
        const { v, seq } = routeSegs(lg)
        if (v)
          for (const pl of seq)
            if (pl.n === n.data)
              for (const i of pl.idx) if (!xs.includes(v.nodes[i])) xs.push(v.nodes[i])
      }
      if (xs.length && !(xs.length === 1 && xs[0] === ref))
        t.div('tp', `Route ${rNum(rt)} goes through ${nameChain(xs)}`)
    }
  // the same for a DADR frame: which of its entities, and which units on the way, this node holds
  if (S.lens === 'ooda' && OO_RES) {
    const here = (x: Ref) => (x.kind === 'person' ? leafOf(x) : visOf(x)) === n.data
    S.ooda.stages.forEach((ids, k) => {
      const xs = ids.map(ooRef).filter((x): x is Ref => !!x && here(x))
      if (xs.length) t.div('tp', `${k + 1} ${OO[k]}: ${xs.map((x) => x.name).join(', ')}`)
    })
    const ds = [...OO_RES.dias.values()].filter((d) => here(d.ent))
    if (ds.length)
      t.div(
        'tp',
        `On the way: ${ds.map((d) => d.ent.name + (OO_RES!.cuts.has(d.id) ? ' (cut point)' : '')).join(', ')}`
      )
  }
  const fl = ref.kind === 'person' ? A.pflags.get(ref) : ref.isUnit ? A.flags.get(ref) : null
  if (fl && fl.length)
    t.div(
      'warn',
      (fl.length === 1 ? '1 gap involves' : fl.length + ' gaps involve') +
        ' this ' +
        (ref.kind === 'person' ? 'person' : 'unit') +
        (S.lens === 'gaps' ? ': click it to list them' : '')
    )
  // a folded group: how many of its units have gaps (its ▲ in the Gaps lens)
  const ug = ref.kind !== 'person' && !ref.isUnit ? A.entFlag.get(ref) : 0
  if (ug)
    t.div(
      'warn',
      `${ug === 1 ? '1 unit' : ug + ' units'} in it ${ug === 1 ? 'has' : 'have'} gaps${S.lens === 'gaps' ? ': click it to list them' : ''}`
    )
  if (ref.kind === 'person' && !ref.adj.length) t.div('warn', 'No recorded communication')
  t.div(
    'hint',
    ref.kind === 'person'
      ? 'Double-click to fold the unit back'
      : ref.isUnit
        ? 'Double-click to show its people'
        : 'Double-click to open'
  )
  return t.out
}
export function edgeTip(e: VEdge): TipLine[] {
  const t = lines()
  t.strong(nm(e.s.ref) + ' ↔ ' + nm(e.t.ref))
  t.div(
    null,
    `${mName(e.m)} · ${plural(e.count, 'message')} · ${plural(e.links.length, 'person pair')}`
  )
  return t.out
}
export function bandTip(n: HNode): TipLine[] {
  const r = n.data.ref as Ref,
    t = lines()
  t.strong(r.name)
  const c = crumbs(r)
  if (c) t.div('tp', c)
  t.div(null, typeName(r) + ' · ' + plural(r.kind === 'person' ? 1 : r.nPeople, 'person', 'people'))
  t.div('hint', 'Click to fold into one node')
  return t.out
}
