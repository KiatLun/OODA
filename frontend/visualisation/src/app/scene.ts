/* The ring's scene: OA-4's draw(), worked out before React renders it. computeScene() builds the tree at the Detail
   level, lays it out round the circle, sums the traffic between the places, works out what the lens lights, and
   builds the overlay (routes, gaps, the frame's marks). The ring's components (src/ring) only render what it holds:
   the places as xyflow nodes, the traffic as xyflow edges, the rest in layers inside xyflow's viewport. The Structure
   lens lays the same tree out as a chart of its reporting lines instead (src/app/structure.ts).

   refresh() is what every action calls once it has changed the state: it picks the model the lens works on, works out
   the DADR frame's routes, the scene, and bumps the app's version so React draws it all again. */
import { arc } from 'd3-shape'
import { computeAutoOpen, computeFocus, gapMarked } from './gaps'
import { aggregate, arcLine, isNamed, layout, pickLabels, provFrac, tracksOn } from './layout'
import { pickModel } from './load'
import { computeOoda, ooCount } from './ooda'
import { buildOverlay, type Overlay } from './overlay'
import { FIG, FOCUS, G, M, S, SCOPED, VE, bump, setVE } from './state'
import { computeStructure, orgOn } from './structure'
import { computeTree, frameRing } from './tree'
import { TAU, fitText, fmt, pt, textW } from './util'
import { V } from '../ring/vsvg'
import type { HNode, PlaceRef } from './types'

const ARC = arc()
export const arcD = (ri: number, ro: number, a0: number, a1: number) =>
  ARC({ innerRadius: ri, outerRadius: ro, startAngle: a0, endAngle: a1 }) || ''

/** a reporting line's arc round the ring, and its name along it when there is room */
export interface Band {
  id: string
  n: HNode
  d: string
  cls: string
  label: { pid: string; pd: string; text: string; px: number; d1: boolean } | null
}
/** a stretch of one channel's track round the ring: set up (m{k}) or not (no) */
export interface Cell {
  c: string
  d: string
}
export interface Scene {
  /** something to draw (the data is in, the ring has room, the frame is not empty) */
  ready: boolean
  /** what the zoom note says instead, when there is nothing to draw */
  empty: string
  W: number
  H: number
  /** the ring's centre in the flow (screen pixels at zoom 1) */
  cx: number
  cy: number
  bands: Band[]
  cells: Cell[]
  overlay: Overlay
  /** each link's class with nothing hovered, by key, and its stroke width */
  edgeCls: Map<string, string>
  edgeW: Map<string, number>
  /** the places lit with nothing hovered (their names bold, the rest greyed); null: none */
  near: Set<string> | null
  dense: boolean
  /** the version of the scene, for the components that memoise on it */
  sv: number
}
const blankOverlay = (): Overlay => ({ focus: V.root().el, badges: V.root().el, balls: [] })
const blank = (sv: number): Scene => ({
  ready: false,
  empty: '',
  W: FIG.W,
  H: FIG.H,
  cx: 0,
  cy: 0,
  bands: [],
  cells: [],
  overlay: blankOverlay(),
  edgeCls: new Map(),
  edgeW: new Map(),
  near: null,
  dense: false,
  sv,
})
export let SCENE: Scene = blank(0)

function computeBands(): Band[] {
  const Gm = G!,
    out: Band[] = []
  let i = 0
  Gm.hier.each((n0) => {
    const n = n0 as HNode
    if (!n.children || n.depth === 0 || !Gm.bands[n.depth]) return
    const lv = n.leaves(),
      [ri, ro] = Gm.bands[n.depth]
    const a0 = lv[0].x - Gm.step / 2 + 0.003,
      a1 = lv[lv.length - 1].x + Gm.step / 2 - 0.003
    if (a1 <= a0) return
    // OA-4 classed these "channel", which no style rule matches; "band" is what its stylesheet styles
    const b: Band = {
      id: n.data.id,
      n,
      d: arcD(ri, ro, a0, a1),
      cls: 'band d' + n.depth + (Gm.named.has(n.depth) ? '' : ' hl'),
      label: null,
    }
    out.push(b)
    if (ro - ri < 10) return
    const rm = (ri + ro) / 2,
      room = (a1 - a0) * rm - 16,
      ref = n.data.ref
    const px =
      n.depth === 1
        ? Math.min(13, Math.max(11, ro - ri))
        : Math.min(12, Math.max(10.5, ro - ri + 0.5))
    const name = [ref.name, 'short' in ref ? ref.short : null].find(
      (x): x is string => !!x && textW(x, px, 500) <= room
    )
    if (!name) return
    const am = (a0 + a1) / 2,
      rev = am > Math.PI / 2 && am < (3 * Math.PI) / 2
    b.label = { pid: 'bp' + i++, pd: arcLine(rm, a0, a1, rev), text: name, px, d1: n.depth === 1 }
  })
  return out
}

/* the channel tracks: one ring per channel, a cell per place (people of one unit share one run), filled for the share
   of the place set up for it. None in Explore */
function computeCells(): Cell[] {
  if (!tracksOn()) return []
  const Gm = G!,
    pad = Math.min(Gm.step * 0.14, 0.006),
    cells: Cell[] = []
  const runs: { a: HNode; b: HNode; sig: string | null; parent: HNode | null; ref: PlaceRef }[] = []
  let cur: (typeof runs)[number] | null = null
  for (const n of Gm.leaves) {
    const ref = n.data.ref,
      sig = ref.kind === 'person' && !ref.own ? ref.unit.id : null
    if (cur && sig && cur.sig === sig && cur.parent === n.parent) {
      cur.b = n
      continue
    }
    runs.push((cur = { a: n, b: n, sig, parent: n.parent as HNode | null, ref }))
  }
  for (const r of runs) {
    const a0 = r.a.x - Gm.step / 2 + pad,
      a1 = r.b.x + Gm.step / 2 - pad
    for (let k = 0; k < M.K; k++) {
      const ri = Gm.ringIn + k * (Gm.tw + Gm.tg),
        ro = ri + Gm.tw,
        f = provFrac(r.ref, k)
      if (f < 1) cells.push({ c: 'cell no', d: arcD(ri, ro, a0, a1) })
      if (f > 0) cells.push({ c: 'cell m' + k, d: arcD(ri, ro, a0, a0 + f * (a1 - a0)) })
    }
  }
  return cells
}

/* what the lens lights on the ring with nothing hovered (OA-4's applyHighlight): each link's class, and the places
   whose names stay dark. Explore's traffic is grey until asked for: its selection lights its links as hovering does,
   and a channel picked in the legend shows all of its traffic, inside the services as well as between them */
export function light() {
  const lens = S.lens,
    lit = S.lit,
    F = lens === 'explore' && S.sel && FOCUS.leaves.size ? FOCUS.leaves : null
  const cls = new Map<string, string>()
  for (const e of VE) {
    const c = 'e m' + e.m
    let x: string
    if (F) x = c + (F.has(e.s.id) || F.has(e.t.id) ? ' lit hot' : ' dim')
    else if (lit.size) x = c + (lit.has(e.m) ? ' lit' : ' dim')
    // Gaps: the traffic stays in the background, off-plan links too; they are links, not gaps
    else if (lens === 'gaps') x = c + (FOCUS.active ? ' dim' : ' faint')
    else if (lens === 'trace' || lens === 'ooda') x = c + ' faint'
    else x = c
    cls.set(e.k, x)
  }
  let near: Set<string> | null = null
  if (F) {
    near = new Set(F)
    for (const e of VE) {
      if (F.has(e.s.id)) near.add(e.t.id)
      if (F.has(e.t.id)) near.add(e.s.id)
    }
  } else if (FOCUS.active) near = FOCUS.leaves
  SCENE.edgeCls = cls
  SCENE.near = near
  SCENE.sv++
}
/** a channel picked or dropped in the legend: only the lighting changes */
export function relight() {
  if (SCENE.ready) light()
  bump()
}

export function computeScene() {
  const W = FIG.W,
    H = FIG.H
  SCENE = blank(SCENE.sv + 1)
  if (!M) return
  // the Structure tab (the same tree as a chart of its reporting lines) and the Frame tab's Structure frame: no traffic
  if (orgOn()) {
    S.autoOpen = computeAutoOpen()
    computeTree()
    setVE([])
    computeStructure()
    return
  }
  if (W < 60 || H < 60) return
  if (frameRing() && !ooCount()) {
    SCENE.empty =
      'The frame is empty: add entities to its stages on the board, with the search in each stage.'
    return
  }
  S.autoOpen = computeAutoOpen()
  computeTree()
  layout(W, H)
  aggregate()
  computeFocus()
  const Gm = G!,
    lw = Math.log1p(Gm.maxCount)
  Object.assign(SCENE, {
    ready: true,
    cx: W / 2 + Gm.dx,
    cy: H / 2,
    bands: computeBands(),
    cells: computeCells(),
    overlay: buildOverlay(),
    dense: VE.length > 900,
  })
  for (const e of VE) SCENE.edgeW.set(e.k, +(0.5 + (2.6 * Math.log1p(e.count)) / lw).toFixed(2))
  light()
}

/* ---------- the names round the ring ----------
   They keep their size on screen when the ring is zoomed (k), so zooming in makes room to name the places in between;
   the note by the zoom buttons says how many are named. Places on a route (or in a selection) are always named, so
   their names can sit closer together than a line of text: they fan out a little along the ring, a name moved off its
   place keeping a short leader to it. Not where a mark starts each name (the frame on its own): there the mark and its
   name stay together. The Gaps lens' ▲ is part of the name, so it moves with it */
export interface Label {
  id: string
  tr: string
  anchor: 'start' | 'end'
  cls: string
  parts: { t: string; tri?: boolean }[]
}
export interface Lead {
  id: string
  x1: number
  y1: number
  x2: number
  y2: number
}
export interface Labels {
  labels: Label[]
  leads: Lead[]
  note: string
  LF: number
  k: number
}
const deg = (a: number) => (a * 180) / Math.PI
export function computeLabels(k: number): Labels {
  if (!SCENE.ready || !G) return { labels: [], leads: [], note: SCENE.empty, LF: 12.5, k }
  const Gm = G,
    LF = Gm.LF / k,
    LH = Gm.LH / k,
    maxW = (Gm.labelSpace || Gm.cap) - 4
  const shown =
    Gm.labelSpace > 0
      ? pickLabels(
          Gm.leaves,
          (n) => n.x,
          LH / Gm.rLabel,
          (n) => Math.min(n.sp || 1, n.sn || 1) * Gm.step * Gm.rLabel >= LH,
          TAU
        )
      : Gm.leaves.filter(isNamed)
  // the full name when it fits, else the short name, else the name cut short
  const labTxt = (r: PlaceRef, w = maxW) =>
    'short' in r && r.short && textW(r.name, LF) > w
      ? fitText(r.short, w, LF)
      : fitText(r.name, w, LF)
  const at = new Map(shown.map((l) => [l, l.x])),
    need = LH / Gm.rLabel,
    ord = [...shown].sort((a, b) => a.x - b.x),
    m = ord.length
  if (m > 1 && m * need < TAU * 0.95 && !Gm.markW)
    for (let it = 0; it < 300; it++) {
      let moved = false
      for (let i = 0; i < m; i++) {
        const A = ord[i],
          B = ord[(i + 1) % m],
          d = at.get(B)! - at.get(A)! + (i === m - 1 ? TAU : 0)
        if (d < need * 0.97) {
          const s = (need - d) / 2
          at.set(A, at.get(A)! - s)
          at.set(B, at.get(B)! + s)
          moved = true
        }
      }
      if (!moved) break
    }
  const ang = (l: HNode) => {
    const a = at.get(l)! % TAU
    return a < 0 ? a + TAU : a
  }
  const leads: Lead[] = []
  for (const l of shown) {
    if (Math.abs(at.get(l)! - l.x) * Gm.rLabel < 2) continue
    const [x1, y1] = pt(Gm.rLabel - 3, l.x),
      [x2, y2] = pt(Gm.rLabel + Gm.markW - 1, at.get(l)!)
    leads.push({ id: l.data.id, x1, y1, x2, y2 })
  }
  const near = SCENE.near
  const labels = shown.map((n): Label => {
    const a = ang(n),
      left = a > Math.PI,
      id = n.data.id
    const tr = `rotate(${(deg(a) - 90).toFixed(2)}) translate(${(Gm.rLabel + Gm.markW).toFixed(1)},0)${left ? ' rotate(180)' : ''}`
    const cls = 'lb' + (near ? (near.has(id) ? ' on' : ' off') : '')
    // a place with a gap (Gaps lens): ▲ before the name on the right half, after it on the left, so it always sits on
    // the side nearest the ring
    if (!gapMarked(n))
      return { id, tr, anchor: left ? 'end' : 'start', cls, parts: [{ t: labTxt(n.data.ref) }] }
    const t = labTxt(n.data.ref, maxW - textW('▲ ', LF))
    return {
      id,
      tr,
      anchor: left ? 'end' : 'start',
      cls,
      parts: left ? [{ t }, { t: ' ▲', tri: true }] : [{ t: '▲ ', tri: true }, { t }],
    }
  })
  const n = Gm.leaves.length
  const note =
    Gm.labelSpace <= 0
      ? 'Hover a dot for its name'
      : shown.length < n
        ? `${fmt(shown.length)} of ${fmt(n)} names shown · zoom in for more`
        : ''
  return { labels, leads, note, LF, k }
}

export function refresh() {
  if (!SCOPED) return // nothing to draw until the data has arrived
  pickModel()
  if (frameRing()) computeOoda()
  // the panel at full width only for the DADR frame, where it holds the board
  if (S.max === 'panel' && !frameRing()) S.max = null
  computeScene()
  bump()
}
