/* The ring's geometry: the radius, the bands of the reporting lines, the channel tracks, the room for names, and every
   place's angle (d3-hierarchy's cluster layout round the circle). Links are bundled through the middle along the tree
   (d3-shape's radial line with curveBundle). */
import { cluster, hierarchy } from 'd3-hierarchy'
import { curveBundle, lineRadial } from 'd3-shape'
import { FOCUS, G, GSET, HN, LEGEND_BOX, M, S, T, VE, setG, setHN, setVE } from './state'
import { frameRing, leafOf } from './tree'
import { TAU, pt, textW } from './util'
import type { HNode, PlaceRef, TNode, VEdge } from './types'

/** whether the ring draws the channel tracks (the channels each unit is set up for), and the tooltips name them.
 * Explore shows only the traffic, each link in its channel's colour */
export const tracksOn = () => S.lens !== 'explore'

export function layout(W: number, H: number) {
  const hier = hierarchy<TNode>(T.root, (d) => d.kids) as unknown as HNode
  let R = Math.max(130, Math.min(W, H) / 2 - 6),
    dx = 0
  const lg = LEGEND_BOX
  if (lg && lg.over) {
    // slide the circle right (and shrink it a little if needed) so it does not sit under the legend box. It never
    // shrinks by more than a tenth for the legend: past that the legend may cover the edge of the ring (fold it with ×)
    const lw = lg.right,
      lh = lg.bottom,
      R0 = R
    const clear = () => {
      const cx = W / 2 + dx,
        cy = H / 2
      return Math.hypot(cx - Math.min(cx, lw), cy - Math.min(cy, lh)) >= R
    }
    let ok = false
    while (!ok && R > R0 * 0.9) {
      for (dx = 0; dx <= Math.max(0, W / 2 - R - 4); dx += 4)
        if (clear()) {
          ok = true
          break
        }
      if (!ok) R -= 6
    }
    if (!ok) dx = Math.max(0, W / 2 - R - 4)
  }
  const narrow = R < 250
  let maxD = 0
  hier.each((n) => {
    if (n.children && n.depth > maxD) maxD = n.depth
  })
  const leaves = hier.leaves() as HNode[],
    n = leaves.length
  // two levels are named bands, sized to the chart: the outermost one, and the level just above most of the
  // visible nodes (clusters when hospitals are shown, say). Other levels are hairlines; inner ones labels may cross
  const cl = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v)),
    bw = [0, cl(R * 0.048, 12, 18), cl(R * 0.04, 10, 15)]
  const pc = new Map<number, number>()
  for (const l of leaves) if (l.depth - 1 >= 2) pc.set(l.depth - 1, (pc.get(l.depth - 1) || 0) + 1)
  let nd = 2,
    nb = -1
  for (const [d, c] of pc)
    if (c > nb || (c === nb && d > nd)) {
      nb = c
      nd = d
    }
  nd = Math.max(1, Math.min(nd, maxD))
  const named = new Set([1, nd]),
    bands: [number, number][] = []
  let r = R
  for (let d = 1; d <= Math.min(maxD, nd); d++) {
    if (named.has(d)) {
      const w = d === 1 ? bw[1] : bw[2]
      bands[d] = [r - w, r]
      r -= w + 2
    } else {
      bands[d] = [r - 3.5, r]
      r -= 5
    }
  }
  for (let d = nd + 1, rh = r; d <= maxD; d++, rh -= 4.5) bands[d] = [rh - 3, rh]
  const hair = Math.max(0, maxD - nd) * 4.5
  // the channel tracks, between the dots and the names; without them, a gap that keeps the names off the dots
  const tw = R < 320 ? 2.4 : 3,
    tg = 0.8,
    ringW = tracksOn() ? M.K * (tw + tg) : 3
  let LF = R < 280 ? 11 : R < 360 ? 12 : 12.5,
    LH = LF + 1
  let sepSum = 0
  const multi = M.groups.length > 1 && M.goff === 1,
    g1 = (l: HNode) => {
      let x = l
      while (x.depth > 1) x = x.parent!
      return x
    }
  // people revealed for a route or a selection get extra angle so their names don't overlap
  const fp = (l: HNode) => S.focusPeople.has(l.data.ref as never)
  const base = (a: HNode, b: HNode) => (a.parent === b.parent ? 1 : 2) * (fp(a) || fp(b) ? 1.8 : 1),
    fac = new Map<HNode, number>()
  if (multi) {
    const span = new Map<HNode, number>()
    leaves.forEach((l, i) => {
      const nx = leaves[(i + 1) % n]
      if (g1(l) === g1(nx)) span.set(g1(l), (span.get(g1(l)) || 0) + base(l, nx))
    })
    // entities outside every service (a joint HQ) keep their natural size
    const gs = [...new Set(leaves.map(g1))],
      isSv = (g: HNode) => GSET.has(g.data.id),
      sv = gs.filter(isSv),
      sp = (g: HNode) => span.get(g) || 1
    const tot = gs.reduce((a, g) => a + sp(g), 0),
      big = Math.max(1, ...sv.map(sp))
    for (const g of gs)
      fac.set(g, !isSv(g) ? 1 : (sv.length === 2 ? big : Math.max(sp(g), tot * 0.12)) / sp(g))
  }
  const sepOf = (a: HNode, b: HNode) =>
    !multi ? base(a, b) : g1(a) !== g1(b) ? 5 : base(a, b) * fac.get(g1(a))!
  leaves.forEach((l, i) => {
    const nx = leaves[(i + 1) % n]
    l.sn = n > 1 ? sepOf(l, nx) : 2
    sepSum += l.sn
    nx.sp = l.sn
  })
  if (n === 1) leaves[0].sp = 2
  const step = TAU / Math.max(1, sepSum)
  // label room: only as wide as the longest label that has space to show, and never so wide that the links get less
  // than 56% of the radius when the ring holds many places (the middle is where their lines are read), or half of it
  // when it holds few (few lines, and longer names are worth more); labels share their room with the hairlines.
  // The frame on its own has few places and only its own routes through the middle, so its names get more room, and
  // each name starts with its mark (the stage number, or ◇ for a unit on the way): markW keeps room for it. The Gaps
  // lens keeps no room of its own: its ▲ is part of the name (the labels layer), so its ring is Explore's
  const fr = frameRing(),
    markW = fr ? 20 : 0
  const r0For = (Ls: number) => Math.max(56, r - 3 - Math.max(Ls, hair) - 5 - ringW - 2 - markW)
  const cap = Math.max(
    52,
    Math.min(fr ? 170 : 150, r - 10 - ringW - markW - R * (fr ? 0.28 : n > 40 ? 0.56 : 0.5))
  )
  // a narrower label zone moves the labels outward where they have more room, so prefer the widest zone in which at
  // least half the leaves can be named; failing that, the one that names the most. Where units sit closer together
  // than a line of text, only some of them are named. The count uses the same choice as the labels layer, so a zone is
  // kept only if the names it promises are the names drawn
  for (let i = 0, a = 0; i < n; i++) {
    leaves[i].p0 = a
    a += leaves[i].sn!
  }
  const labelable = (Ls: number) => {
    const need = LH / (step * (r0For(Ls) + ringW + 7))
    return pickLabels(
      leaves,
      (l) => l.p0!,
      need,
      (l) => Math.min(l.sp!, l.sn!) >= need,
      sepSum
    )
  }
  // Leaves sit a whole number of steps apart, so a name that needs a hair more than two steps takes three: a crowded
  // ring may take its names 1px smaller (never under 10.5px) to name every other leaf, not every third
  let labelSpace = 0,
    best: { Ls: number; f: HNode[]; LF: number } | null = null
  for (const f of [LF, LF - 1].filter((f) => f >= 10.5)) {
    LH = f + 1
    for (const Ls of [cap, cap * 0.82, cap * 0.66, Math.min(cap, 64), Math.min(cap, 52)]) {
      const fitting = labelable(Ls)
      if (!best || fitting.length > best.f.length) best = { Ls, f: fitting, LF: f }
      if (fitting.length >= n * 0.5) {
        best = { Ls, f: fitting, LF: f }
        break
      }
    }
    if (best!.f.length >= n * 0.5) break
  }
  LF = best!.LF
  LH = LF + 1
  if (best && best.f.length >= Math.max(1, n * 0.15))
    labelSpace = Math.min(best.Ls, Math.max(...best.f.map((l) => textW(l.data.ref.name, LF))) + 6)
  // people revealed for a route or a selection are always labelled, so keep room for their names
  const must = leaves.filter((l) => fp(l))
  if (must.length)
    labelSpace = Math.max(
      labelSpace,
      Math.min(cap, Math.max(...must.map((l) => textW(l.data.ref.name, LF))) + 6)
    )
  const r0 = r0For(labelSpace)
  cluster<TNode>()
    .size([TAU, r0])
    .separation(sepOf as never)(hier as never)
  const hn = new Map<string, HNode>()
  hier.each((h) => hn.set(h.data.id, h as HNode))
  setHN(hn)
  setG({
    W,
    H,
    R,
    dx,
    r0,
    bands,
    named,
    tw,
    tg,
    ringIn: r0 + 2,
    rLabel: r0 + 2 + ringW + 5,
    markW,
    labelSpace,
    cap,
    LF,
    LH,
    step,
    narrow,
    hier,
    leaves,
    maxCount: 1,
  })
}

const lineR = lineRadial<HNode>()
  .radius((d) => d.y)
  .angle((d) => d.x)
/** a link through the middle, bundled along the tree: beta near 1 follows the tree, lower is straighter */
export const pathFor = (s: TNode, t: TNode, beta: number) => {
  const a = HN.get(s.id),
    b = HN.get(t.id)
  return a && b ? lineR.curve(curveBundle.beta(beta))(a.path(b) as HNode[]) || '' : ''
}
export const betaFor = (m: number) => 0.86 - 0.025 * (m % 5)
export const arcLine = (r: number, a0: number, a1: number, rev: boolean) => {
  a1 = Math.min(a1, a0 + TAU - 0.01)
  const [x0, y0] = pt(r, a0),
    [x1, y1] = pt(r, a1),
    lg = a1 - a0 > Math.PI ? 1 : 0
  return rev
    ? `M${x1},${y1}A${r},${r} 0 ${lg} 0 ${x0},${y0}`
    : `M${x0},${y0}A${r},${r} 0 ${lg} 1 ${x1},${y1}`
}
/** the share of a place set up for channel k: 0 or 1 for a unit or a person, the share of its units for a formation */
export const provFrac = (ref: PlaceRef, k: number) =>
  ref.kind === 'person' || ref.kind === 'rest' || ref.isUnit
    ? ref.avail!.has(k)
      ? 1
      : 0
    : ref.cov![k]

/** the traffic between the places on the ring: one link per pair of places, channel and plan */
export function aggregate() {
  const agg = new Map<string, VEdge>()
  let max = 1
  for (const l of G!.leaves) l.data.internal = 0
  // the frame on its own carries only its routes (drawn by the overlay), not the rest of the traffic
  if (frameRing()) {
    setVE([])
    G!.maxCount = 1
    return
  }
  for (const L of M.links) {
    let s = leafOf(L.a),
      t = leafOf(L.b)
    if (s === t) {
      s.internal = (s.internal || 0) + L.count
      continue
    }
    if (s.id > t.id) [s, t] = [t, s]
    const k = s.id + '|' + t.id + '|' + L.m
    let e = agg.get(k)
    if (!e) {
      agg.set(
        k,
        (e = {
          k,
          s,
          t,
          m: L.m,
          count: 0,
          links: [],
        })
      )
    }
    e.count += L.count
    e.links.push(L)
    if (e.count > max) max = e.count
  }
  setVE([...agg.values()].sort((a, b) => a.count - b.count))
  G!.maxCount = max
  for (const e of VE) e.d = pathFor(e.s, e.t, betaFor(e.m))
}

/* which leaves get a name: people only when they have room on both sides (or are on a route). Units and formations
   packed tighter than a line of text are named one in every few: folded formations first, then HQs and bigger units.
   `at` is a leaf's place round the circle (the whole circle is `period`), `need` the room one line of text takes there.
   layout() sizes the label zone with this same choice. A place always named: in the focus, or named without being lit
   (the ends of the Gaps lens' dotted lines) */
export const isNamed = (n: HNode) => FOCUS.leaves.has(n.data.id) || FOCUS.named.has(n.data.id)
const labelRank = (n: HNode) => {
  const r = n.data.ref
  return (
    (isNamed(n) ? 2e9 : 0) +
    (r.kind !== 'person' && r.kind !== 'rest' && !r.isUnit ? 1e6 : 0) +
    (r.kind !== 'person' && r.kind !== 'rest' && r.type === 'hq' ? 40 : 0) +
    (r.kind === 'person' ? 0 : r.nPeople || 0)
  )
}
export function pickLabels(
  leaves: HNode[],
  at: (n: HNode) => number,
  need: number,
  roomBoth: (n: HNode) => boolean,
  period: number
) {
  const ang: number[] = [],
    shown: HNode[] = []
  const clear = (a: number) =>
    ang.every((b) => {
      const d = Math.abs(a - b)
      return Math.min(d, period - d) >= need * 0.999
    })
  for (const n of [...leaves].sort((a, b) => labelRank(b) - labelRank(a) || at(a) - at(b))) {
    const isP = n.data.ref.kind === 'person',
      foc = isNamed(n)
    if (foc || (isP ? roomBoth(n) : clear(at(n)))) {
      shown.push(n)
      if (!isP || foc) ang.push(at(n))
    }
  }
  return shown
}
