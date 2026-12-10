/* What the analyst does: every click, key and pick, as OA-4 wired them. Each changes the state, then calls refresh()
   (src/app/scene.ts), which works out what to draw and has React draw it. The panels' buttons keep OA-4's data-act
   names, so the UI tests can find them. */
import { ROUTE_MAX, STOP_MAX } from './consts'
import { gapEnds, gapItems } from './gaps'
import { refOf } from './groups'
import { LENSES, applyGroups, hiddenId, showGroupOf } from './load'
import { ooAnalysis, ooExampleDef, ooFrom, ooPut, ooSave, ooStageOf, ooText } from './ooda'
import { refresh } from './scene'
import { A, GROUPS, M, OO_RES, S, ooEmpty, orgEmpty, useHover, usePop } from './state'
import { inside, kindSave, orgFrame, orgSave, orgText } from './structure'
import { tipHide } from './tips'
import {
  RT,
  computeAllTraces,
  computeRoute,
  ensureRoute,
  newRoute,
  openPair,
  pickTarget,
  randomPair,
} from './trace'
import { frameRing, openTo, realRef } from './tree'
import type { Entity } from '../core/types'
import type { FrameKind, GapCat, HNode, Lens, OodaTab, RouteIdx } from './types'

/* ---------- where the page is: the panel to scroll back to the top, what to focus once React has drawn ---------- */
export const dom: { panel: HTMLElement | null; fig: HTMLElement | null } = {
  panel: null,
  fig: null,
}
let pendingFocus: string | null = null
/** focus the element matching sel once the next render is on screen */
export const focusAfter = (sel: string) => {
  pendingFocus = sel
}
export function applyFocus() {
  if (!pendingFocus) return
  const sel = pendingFocus
  pendingFocus = null
  const put = (el: HTMLElement | null) => {
    if (!el) return false
    el.focus({ preventScroll: true })
    if (el instanceof HTMLInputElement && (el.id === 'oo-title' || el.id === 'of-title'))
      el.select()
    return true
  }
  // a box the DADR board places one render later (it is laid out, then drawn) gets the focus on the next frame
  if (!put(document.querySelector<HTMLElement>(sel)))
    requestAnimationFrame(() => {
      put(document.querySelector<HTMLElement>(sel))
    })
}
const panelTop = () => {
  if (dom.panel) dom.panel.scrollTop = 0
}

/* ---------- the lenses ---------- */
export function setLens(l: Lens) {
  S.lens = l
  useHover.setState({ leaf: null, edge: null })
  tipHide()
  if (location.hash.slice(1) !== l) location.hash = l
  refresh()
  panelTop()
}
/** the Frame tab: show its DADR frame or its Structure frame (each is kept as it was left) */
export function setFrameKind(k: FrameKind) {
  if (S.fkind === k) return
  S.fkind = k
  kindSave()
  useHover.setState({ leaf: null, edge: null })
  tipHide()
  refresh()
  panelTop()
}
/** the Detail level: a level's number, every unit, or every person */
export function setBase(b: string) {
  S.base = /^\d+$/.test(b) ? +b : (b as 'unit' | 'person')
  S.baseAuto = false
  S.open.clear()
  S.closed.clear()
  refresh()
}
/** the Services filter: one service on or off, only one, or all of them */
export function groupToggle(id: string) {
  if (S.groups.has(id)) {
    if (S.groups.size === 1) return
    S.groups.delete(id)
  } else S.groups.add(id)
  afterGroups(`#gbar [data-g="${CSS.escape(id)}"]`)
}
export function groupOnly(id: string) {
  S.groups = new Set([id])
  afterGroups(`#gbar [data-g="${CSS.escape(id)}"]`)
}
export function groupAll() {
  if (S.groups.size === GROUPS.length) return
  S.groups = new Set(GROUPS.map((g) => g.id))
  afterGroups('#gbar [data-gall]')
}
function afterGroups(focus: string) {
  applyGroups()
  refresh()
  focusAfter(focus)
}
export function toggleMax(which: 'ring' | 'panel') {
  S.max = S.max === which ? null : which
  refresh()
}

/* ---------- the ring ---------- */
let clickTimer = 0
/** a click on a place: in DADR select it (or its ◇), in Trace set a stop (a unit opens a list of its people), in Gaps
 * list only its gaps, in Explore its details. A double-click opens or folds it instead */
export function leafClick(ev: { shiftKey: boolean; clientX: number; clientY: number }, n: HNode) {
  const shift = ev.shiftKey,
    at = { clientX: ev.clientX, clientY: ev.clientY }
  clearTimeout(clickTimer)
  clickTimer = window.setTimeout(() => {
    const ref = realRef(n.data.ref)
    if (S.lens === 'ooda') {
      // on the frame: select it. A unit on the way: its details, as its ◇ on the board
      const r = n.data.ref,
        id = r.kind === 'rest' ? r.unit.id : r.id,
        k = 'u:' + id
      if (ooStageOf(id) >= 0) {
        S.ooda.sel = S.ooda.sel === id ? null : id
        S.ooda.dia = null
      } else if (OO_RES && OO_RES.dias.has(k)) {
        S.ooda.dia = S.ooda.dia === k ? null : k
        S.ooda.sel = null
      }
      refresh()
      return
    }
    if (S.lens === 'trace') {
      const w = pickTarget(shift),
        r = n.data.ref
      if (r.kind === 'person') setStop(w, r.id)
      else openPop(at, w, r.kind === 'rest' ? r.unit : r)
      return
    }
    if (S.lens === 'gaps') {
      S.gaps.filter = S.gaps.filter === ref.id ? null : ref.id
      S.gaps.sel = null
      refresh()
      return
    }
    S.sel = S.sel === ref.id ? null : ref.id
    refresh()
    panelTop()
  }, 230)
}
export function leafDbl(n: HNode) {
  clearTimeout(clickTimer)
  const ref = n.data.ref
  if (ref.kind === 'rest') {
    S.closed.delete(ref.unit.id)
    S.open.add(ref.unit.id)
  } else if (ref.kind === 'person') {
    S.closed.add(ref.unit.id)
    S.open.delete(ref.unit.id)
  } else if (ref.kids.length || ref.people.length) {
    S.closed.delete(ref.id)
    S.open.add(ref.id)
  }
  tipHide()
  refresh()
}
/** a click on a reporting line's arc folds it into one place */
export function bandClick(n: HNode) {
  const r = n.data.ref
  if (r.kind === 'person' || r.kind === 'rest' || r === M.root) return
  S.closed.add(r.id)
  S.open.delete(r.id)
  tipHide()
  refresh()
}

/* ---------- Trace: the stops ---------- */
export function setStop(i: number, id: string) {
  const rt = ensureRoute()
  rt.stops[i] = id
  const e = rt.stops.findIndex((x) => !x)
  S.trace.pick = e >= 0 ? e : null
  S.trace.edit = null
  closePop()
  computeRoute(rt)
  refresh()
}
export function openPop(ev: { clientX: number; clientY: number }, w: number, ent: Entity) {
  usePop.setState({ pop: { w, ent, x: ev.clientX, y: ev.clientY } })
}
export function closePop() {
  if (usePop.getState().pop) usePop.setState({ pop: null })
}
/** a stop picked in a route's dropdowns: the next dropdown gets the focus */
export function setStopLevel(rid: number, i: number, lvl: number, value: string) {
  const rt = S.trace.routes.find((r) => r.id === rid)
  if (!rt) return
  rt.stops[i] = value || null
  S.trace.active = rt.id
  S.trace.pick = null
  S.trace.edit = M.people.has(value) ? null : i
  computeRoute(rt)
  refresh()
  const sel = (l: number) => `select[data-r="${rt.id}"][data-s="${i}"][data-lvl="${l}"]`
  focusAfter(document.querySelector(sel(lvl + 1)) ? sel(lvl + 1) : sel(lvl))
}
/** open a pair in Trace: its route if it has one already, else a new route (or the active one, when the routes are
 * full), under the what-if given */
export function tracePair(
  st: string[],
  w: { avoid?: Iterable<number>; out?: Iterable<string>; sanctioned?: boolean }
) {
  openPair(st, w)
  setLens('trace')
}
/** a search hit, or a person or unit picked anywhere: its details in Explore, or its reporting line in Structure (its
 * service put back on the chart) */
export function choose(id: string) {
  if (hiddenId(id)) showGroupOf(id)
  S.sel = id
  // the Structure tab and the Structure frame show it on their chart; the other tabs go to Explore
  setLens(S.lens === 'structure' || orgFrame() ? S.lens : 'explore')
}

const trChanged = () => {
  S.trace.routes.forEach((r) =>
    r.legs.forEach((l) => {
      l.ri = 0
    })
  )
  computeAllTraces()
  refresh()
}
const ooChanged = () => {
  ooSave()
  refresh()
}
const orgChanged = () => {
  orgSave()
  refresh()
}
/** put text on the clipboard: by the Clipboard API, or else the old copy command; false when neither may */
async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const ta = document.createElement('textarea')
    try {
      ta.value = text
      ta.setAttribute('readonly', '')
      ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0'
      document.body.appendChild(ta)
      ta.select()
      return document.execCommand('copy')
    } catch {
      return false
    } finally {
      ta.remove()
    }
  }
}

/** the panels' buttons, by OA-4's data-act names */
export const act = {
  sel: (id: string) => {
    S.sel = id
    setLens('explore')
  },
  clearsel: () => {
    S.sel = null
    refresh()
    panelTop()
  },
  /** the Structure tab or the Structure frame: a box on the chart, or a row of the panel, picked: its reporting line */
  orgSel: (id: string) => {
    S.sel = id
    refresh()
    panelTop()
  },
  /* the Frame tab's Structure frame: the chart shows what is on it, under the formations above it */
  /** one more on the frame (its service put back in the Services filter too, as the DADR frame does) */
  orgAdd: (id: string) => {
    if (hiddenId(id)) showGroupOf(id)
    S.org.only.add(id)
    S.org.v++
    orgChanged()
  },
  /** one taken off the frame (the last: nothing is left opened either) */
  orgDrop: (id: string) => {
    S.org.only.delete(id)
    if (!S.org.only.size) S.org.open.clear()
    S.org.v++
    orgChanged()
  },
  /** everything in a box shown */
  orgOpen: (id: string) => {
    S.org.open.add(id)
    orgChanged()
  },
  /** what + showed in a box hidden again, in the boxes under it too; what is on the frame stays */
  orgFold: (id: string) => {
    for (const o of [...S.org.open]) {
      const x = refOf(o)
      if (o === id || (x && inside(x, id))) S.org.open.delete(o)
    }
    orgChanged()
  },
  /** a new, empty Structure frame */
  orgNew: () => {
    S.org = orgEmpty(S.org.v + 1)
    orgChanged()
    focusAfter('#of-title')
  },
  orgTitle: (t: string) => {
    S.org.title = t
    orgSave()
  },
  /** the Structure frame as text on the clipboard; where copying is blocked, the text in the panel to copy by hand */
  orgCopy: async (): Promise<boolean> => {
    const ok = await copyText(orgText())
    if (!ok) {
      S.org.text = true
      refresh()
      focusAfter('.of-text')
    }
    return ok
  },
  open: (id: string) => {
    S.closed.delete(id)
    S.open.add(id)
    refresh()
  },
  opento: (id: string) => {
    const x = refOf(id)
    if (x) openTo(x)
    refresh()
  },
  fold: (id: string) => {
    S.open.delete(id)
    S.closed.add(id)
    refresh()
  },
  from: (id: string) => {
    const rt = ensureRoute()
    rt.stops[0] = id
    computeRoute(rt)
    setLens('trace')
  },
  to: (id: string) => {
    const rt = ensureRoute()
    rt.stops[rt.stops.length - 1] = id
    computeRoute(rt)
    setLens('trace')
  },
  gshow: (g: string) => {
    if (g && !S.groups.has(g)) {
      S.groups.add(g)
      applyGroups()
      refresh()
    }
  },
  // Trace: the what-if and the cut, force or protect answers
  trTry: (w: { avoid?: number[]; out?: string[]; ban?: string[] }) => {
    const tr = S.trace
    ;(w.avoid || []).forEach((m) => tr.avoid.add(m))
    ;(w.out || []).forEach((x) => tr.out.add(x))
    ;(w.ban || []).forEach((k) => tr.ban.add(k))
    trChanged()
  },
  trUnout: (id: string) => {
    S.trace.out.delete(id)
    trChanged()
  },
  trUnban: (k: string) => {
    S.trace.ban.delete(k)
    trChanged()
  },
  trWclear: () => {
    const tr = S.trace
    tr.avoid.clear()
    tr.out.clear()
    tr.ban.clear()
    trChanged()
  },
  trForce: (m: number) => {
    S.trace.force = S.trace.force === m ? null : m
    refresh()
  },
  trOnly: (m: number | 'all') => {
    S.trace.avoid = new Set(m === 'all' ? [] : M.mediums.map((_, i) => i).filter((i) => i !== m))
    trChanged()
  },
  allow: (m: number) => {
    const av = S.trace.avoid
    if (av.has(m)) av.delete(m)
    else av.add(m)
    trChanged()
  },
  allowAll: () => {
    S.trace.avoid.clear()
    computeAllTraces()
    refresh()
  },
  sanctioned: (on: boolean) => {
    S.trace.sanctioned = on
    trChanged()
    focusAfter('#sanct')
  },
  // Trace: the routes
  route: (i: RouteIdx) => {
    const rt = RT()
    if (rt && rt.legs[rt.leg]) {
      rt.legs[rt.leg].ri = i
      refresh()
    }
  },
  leg: (i: number) => {
    const rt = RT()
    if (rt) {
      rt.leg = i
      refresh()
    }
  },
  pick: (i: number) => {
    S.trace.pick = S.trace.pick === i ? null : i
    refresh()
  },
  edit: (i: number | null) => {
    S.trace.edit = i
    refresh()
  },
  addStop: () => {
    const rt = RT()
    if (rt && rt.stops.length < STOP_MAX) {
      rt.stops.push(null)
      S.trace.pick = rt.stops.length - 1
      S.trace.edit = null
      computeRoute(rt)
      refresh()
    }
  },
  delStop: (i: number) => {
    const rt = RT()
    if (rt && rt.stops.length > 2) {
      rt.stops.splice(i, 1)
      S.trace.pick = null
      S.trace.edit = null
      computeRoute(rt)
      refresh()
    }
  },
  clear: () => {
    const rt = RT()
    if (rt) {
      rt.stops = [null, null]
      rt.leg = 0
      S.trace.pick = 0
      S.trace.edit = null
      computeRoute(rt)
      refresh()
    }
  },
  ex: (i: number | 'r') => {
    const st = i === 'r' ? randomPair() : A.examples[i].stops
    if (st) {
      const rt = ensureRoute()
      rt.stops = [...st]
      rt.leg = 0
      S.trace.pick = null
      S.trace.edit = null
      computeRoute(rt)
      refresh()
    }
  },
  swap: () => {
    const rt = RT()
    if (rt) {
      rt.stops.reverse()
      computeRoute(rt)
      refresh()
    }
  },
  ractive: (id: number) => {
    const tr = S.trace
    tr.active = id
    tr.pick = null
    tr.edit = null
    const rt = RT()
    if (rt) rt.show = true
    refresh()
  },
  rshow: (id: number) => {
    const rt = S.trace.routes.find((r) => r.id === id)
    if (rt) {
      rt.show = !rt.show
      refresh()
    }
  },
  ronly: (id: number) => {
    const tr = S.trace
    tr.routes.forEach((r) => {
      r.show = r.id === id
    })
    tr.active = id
    tr.pick = null
    tr.edit = null
    refresh()
  },
  rall: () => {
    S.trace.routes.forEach((r) => {
      r.show = true
    })
    refresh()
  },
  rdel: (id: number) => {
    const tr = S.trace,
      i = tr.routes.findIndex((r) => r.id === id)
    if (i < 0) return
    const gone = tr.routes.splice(i, 1)[0]
    if (tr.active === gone.id)
      tr.active = tr.routes.length ? tr.routes[Math.min(i, tr.routes.length - 1)].id : null
    const now = RT()
    if (now) now.show = true
    tr.pick = null
    tr.edit = null
    refresh()
  },
  radd: () => {
    if (S.trace.routes.length < ROUTE_MAX) {
      newRoute()
      S.trace.pick = 0
      S.trace.edit = null
      refresh()
    }
  },
  // Gaps
  cat: (c: GapCat) => {
    S.gaps.cat = c
    S.gaps.sel = null
    refresh()
  },
  gap: (c: GapCat, i: number) => {
    const s = S.gaps.sel
    S.gaps.sel = s && s.cat === c && s.i === i ? null : { cat: c, i }
    refresh()
  },
  gapjump: (c: GapCat, i: number) => {
    S.gaps = {
      cat: c === 'gap' ? S.gaps.cat : c,
      sel: { cat: c, i },
      filter: null,
      more: S.gaps.more || c !== 'gap',
    }
    setLens('gaps')
  },
  gapmore: () => {
    S.gaps.more = !S.gaps.more
    if (!S.gaps.more && S.gaps.sel && S.gaps.sel.cat !== 'gap') S.gaps.sel = null
    refresh()
  },
  unfilter: () => {
    S.gaps.filter = null
    S.gaps.sel = null
    refresh()
  },
  gapopen: (i: number) => {
    const x = gapItems('gap')[i]
    if (x) gapEnds(x).flat().forEach(openTo)
    refresh()
  },
  // a gap's two units open in Trace on the network as the gaps see it: no what-if, off-plan traffic counted
  gaptrace: (a: string, b: string) => tracePair([a, b], { sanctioned: false }),
  // DADR
  ooPut: (id: string, k: number) => {
    ooPut(id, k)
    refresh()
  },
  ooDel: (id: string) => {
    ooPut(id, -1)
    refresh()
  },
  ooExample: (k: number) => {
    const v = ooFrom(ooExampleDef(k))
    if (v) {
      v.tab = S.ooda.tab
      S.ooda = v
      ooChanged()
    }
  },
  ooNew: () => {
    S.ooda = Object.assign(ooEmpty(), { avoid: S.ooda.avoid, out: S.ooda.out, tab: S.ooda.tab })
    ooChanged()
    focusAfter('#oo-title')
  },
  ooTab: (k: OodaTab) => {
    S.ooda.tab = k
    refresh()
  },
  ooTitle: (t: string) => {
    S.ooda.title = t
    ooSave()
  },
  ooLoop: (on: boolean) => {
    S.ooda.loop = on
    ooChanged()
    focusAfter('#oo-loop')
  },
  ooTry: (i: number) => {
    const an = ooAnalysis(),
      w = an && an.findings[i] && an.findings[i].what
    if (w) {
      if (w.out != null) S.ooda.out.add(w.out)
      if (w.avoid != null) S.ooda.avoid.add(w.avoid)
      ooChanged()
    }
  },
  ooStry: (key: string) => {
    const an = ooAnalysis(),
      d = an && an.stress.find((x) => x.c.key === key)
    if (d) {
      if (d.c.kind === 'band') S.ooda.avoid.add(d.c.m!)
      else S.ooda.out.add(d.c.id!)
      ooChanged()
    }
  },
  ooOut: (id: string) => {
    S.ooda.out.add(id)
    S.ooda.dia = null
    ooChanged()
  },
  ooUnout: (id: string) => {
    S.ooda.out.delete(id)
    ooChanged()
  },
  ooOutClear: () => {
    S.ooda.out.clear()
    ooChanged()
  },
  ooAllow: (m: number) => {
    const av = S.ooda.avoid
    if (av.has(m)) av.delete(m)
    else av.add(m)
    ooChanged()
  },
  ooShow: (id: string) => {
    if (id.startsWith('u:')) {
      S.ooda.dia = id
      S.ooda.sel = null
    } else {
      S.ooda.sel = id
      S.ooda.dia = null
    }
    refresh()
    document.getElementById('oo-board')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  },
  // the pair opens in Trace under the frame's what-if, with the cut-or-force answers for it
  ooTrace: (a: string, b: string) => tracePair([a, b], { avoid: S.ooda.avoid, out: S.ooda.out }),
  ooDia: (id: string | null) => {
    S.ooda.dia = id && S.ooda.dia === id ? null : id
    S.ooda.sel = null
    refresh()
  },
  ooDiaX: () => {
    S.ooda.dia = null
    refresh()
  },
  ooSel: (id: string) => {
    S.ooda.sel = S.ooda.sel === id ? null : id
    S.ooda.dia = null
    refresh()
  },
  /** a box clicked on the board: selected, and focused again once the board is drawn */
  ooBox: (id: string) => {
    S.ooda.sel = S.ooda.sel === id ? null : id
    S.ooda.dia = null
    focusAfter(`.oo-box[data-id="${CSS.escape(id)}"]`)
    refresh()
  },
  /** an entity found in a stage's search goes in that stage */
  ooAdd: (id: string, k: number) => {
    ooPut(id, k)
    focusAfter('#oo-q' + k)
    refresh()
  },
  /** a box dropped on another stage */
  ooMove: (id: string, k: number) => {
    if (ooStageOf(id) === k) return
    ooPut(id, k)
    focusAfter(`.oo-box[data-id="${CSS.escape(id)}"]`)
    refresh()
  },
  /** the frame as text: on the clipboard, or in a box to copy from when the browser will not allow it */
  ooCopy: async (): Promise<boolean> => {
    const ok = await copyText(ooText())
    if (!ok) {
      S.ooda.text = true
      refresh()
      focusAfter('.oo-text')
    }
    return ok
  },
  legendPick: (m: number) => {
    if (S.lit.has(m)) S.lit.delete(m)
    else S.lit.add(m)
  },
}

/* ---------- keys ---------- */
const typing = (t: EventTarget | null) =>
  !!(t instanceof Element && t.closest('input, textarea, select'))
export function onKey(ev: KeyboardEvent) {
  if (!M) return
  if (ev.key === 'Escape') {
    // either pane at full width comes back to the split
    if (S.max && !typing(ev.target)) S.max = null
    if (usePop.getState().pop) {
      closePop()
      refresh()
      return
    }
    S.trace.pick = null
    S.trace.edit = null
    S.sel = null
    S.gaps.sel = null
    S.ooda.sel = null
    S.ooda.dia = null
    tipHide()
    refresh()
    return
  }
  // the DADR frame: keys 1 to 4 move the selected box to that stage; 0 (or Delete) takes it off the frame
  if (!frameRing() || ev.ctrlKey || ev.metaKey || ev.altKey || typing(ev.target)) return
  const o = S.ooda
  if (/^[1-4]$/.test(ev.key)) {
    ev.preventDefault()
    const k = +ev.key - 1
    if (o.sel && ooStageOf(o.sel) >= 0) {
      ooPut(o.sel, k)
      focusAfter(`.oo-box[data-id="${CSS.escape(o.sel)}"]`)
    }
    refresh()
  } else if (
    (ev.key === '0' || ev.key === 'Delete' || ev.key === 'Backspace') &&
    o.sel &&
    ooStageOf(o.sel) >= 0
  ) {
    ev.preventDefault()
    ooPut(o.sel, -1)
    refresh()
  }
}
export function onHash() {
  const h = location.hash.slice(1) as Lens
  if (LENSES.includes(h) && h !== S.lens) setLens(h)
}
