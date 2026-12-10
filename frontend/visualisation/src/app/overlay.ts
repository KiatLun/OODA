/* What the lens draws over the ring's links: Trace's routes (a hop on several channels as parallel strands, the stops'
   letters and the places between them numbered, a ball running along each route), the Gaps lens' dotted red lines,
   and the DADR frame's routes with each entity's stage number and ◇ on each unit on the way. Built as a tree of SVG
   elements (ring/vsvg.ts) that the ring's layers render inside xyflow's viewport. */
import { curveBasis, line } from 'd3-shape'
import type { Link, Person, Ref } from '../core/types'
import { LET, OO } from './consts'
import { currentGap, gapEndVis, gapEnds, gapsDrawn, isGap } from './gaps'
import { mName, refOf } from './groups'
import { pathFor } from './layout'
import { ooFocusOn, ooRef, ooTouches } from './ooda'
import { G, HN, OO_RES, S, T } from './state'
import { lines, tipHide, tipMove, tipShow } from './tips'
import { RT, rNum, routeSegs, shownRoutes, type SegT } from './trace'
import { leafOf, nm, realRef, visOf } from './tree'
import { TAU, measure, other, plural, pt, textW, type Measured } from './util'
import { V, type VEl } from '../ring/vsvg'
import type { HNode, HopM, Route, TNode } from './types'

export interface Ball {
  paths: Measured[]
  stuck: Measured | null
  label: string
  act: boolean
  fail: boolean
}
export interface Overlay {
  focus: VEl
  badges: VEl
  balls: Ball[]
}
interface HopItem {
  path: Measured | null
  text: string
  cls?: string
  cross?: boolean
  warn?: boolean
  m?: number
  ms?: number[]
}
interface BadgeReq {
  h: HNode
  lab: string
  cls: string
  diamond?: boolean
}

function linePairs(links: Link[]) {
  const seen = new Map<string, { s: TNode; t: TNode; L: Link; n: number }>()
  for (const L of links) {
    let s = leafOf(L.a),
      t = leafOf(L.b)
    if (s === t) continue
    if (s.id > t.id) [s, t] = [t, s]
    const k = s.id + '|' + t.id + '|' + L.m
    if (!seen.has(k)) seen.set(k, { s, t, L, n: 0 })
    seen.get(k)!.n += L.count
  }
  return [...seen.values()]
}
function overlayPath(g: V, s: TNode, t: TNode, cls: string, m?: number | null): Measured | null {
  const d = pathFor(s, t, 0.9)
  if (!d) return null
  g.append('path')
    .attr('class', 'case' + (cls.includes('thin') ? ' thin' : ''))
    .attr('d', d)
  g.append('path')
    .attr('class', cls + (m != null ? ' m' + m : ''))
    .attr('d', d)
  return measure(d)
}
/** a dotted loop on one place, for a gap whose two ends that place holds: from the ring into the middle and back */
function loopPath(g: V, n: TNode, cls: string): Measured | null {
  const h = HN.get(n.id)
  if (!h) return null
  // both feet on the place itself (a quarter of a step either side, so never nearer a neighbour), widening inward
  const a = h.x,
    r = h.y,
    w = Math.min(0.05, G!.step * 0.5),
    cw = Math.max(w * 2.5, 0.05),
    dep = Math.min(64, r * 0.24)
  const p = (rr: number, aa: number) =>
    pt(rr, aa)
      .map((v) => v.toFixed(1))
      .join(',')
  const d = `M${p(r, a - w / 2)}C${p(r - dep, a - cw)} ${p(r - dep, a + cw)} ${p(r, a + w / 2)}`
  g.append('path')
    .attr('class', 'case' + (cls.includes('thin') ? ' thin' : ''))
    .attr('d', d)
  g.append('path').attr('class', cls).attr('d', d)
  return measure(d)
}
type Box = [number, number, number, number]
function hopLabels(g: V, items: HopItem[], placed: Box[] = []) {
  const Gm = G!
  for (const it of items) {
    if (!it.path) continue
    const ks = it.ms || (it.m != null ? [it.m] : [])
    const len = it.path.len,
      w = textW(it.text, 13, 600) + (ks.length || it.cross ? 16 : 0) + (it.warn ? 16 : 0)
    let q: { x: number; y: number } | null = null
    for (const f of [0.5, 0.38, 0.62, 0.28, 0.72, 0.2, 0.8]) {
      let c = it.path.at(len * f)
      const rr = Math.hypot(c.x, c.y)
      if (rr > Gm.r0 - 26) {
        const k = (Gm.r0 - 36) / rr
        c = { x: c.x * k, y: c.y * k }
      }
      const sh = (Math.max(-1, Math.min(1, c.x / Gm.r0)) * w) / 2,
        box: Box = [c.x - w / 2 - sh, c.y - 9, c.x + w / 2 - sh, c.y + 9]
      if (!placed.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) {
        q = c
        placed.push(box)
        break
      }
    }
    let lead: { x: number; y: number } | null = null
    if (!q) {
      const mid = it.path.at(len / 2),
        ang = Math.atan2(mid.x, -mid.y)
      for (const rr of [Gm.r0 - 64, Gm.r0 - 92, Gm.r0 - 120, Gm.r0 - 150]) {
        if (rr < 30) break
        const [cx, cy] = pt(rr, ang),
          sh = (Math.max(-1, Math.min(1, cx / Gm.r0)) * w) / 2,
          box: Box = [cx - w / 2 - sh, cy - 9, cx + w / 2 - sh, cy + 9]
        if (!placed.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) {
          q = { x: cx, y: cy }
          placed.push(box)
          lead = mid
          break
        }
      }
    }
    if (!q) continue
    if (lead)
      g.append('line')
        .attr('class', 'lead')
        .attr('x1', q.x)
        .attr('y1', q.y)
        .attr('x2', lead.x)
        .attr('y2', lead.y)
    const lg = g
      .append('g')
      .attr('class', 'hl')
      .attr(
        'transform',
        `translate(${(q.x - w / 2 - (Math.max(-1, Math.min(1, q.x / Gm.r0)) * w) / 2).toFixed(1)},${q.y.toFixed(1)})`
      )
    let x = 0
    if (ks.length) {
      const n = Math.min(ks.length, 3)
      ks.slice(0, 3).forEach((m, k) => {
        const yy = (k - (n - 1) / 2) * 4
        lg.append('line')
          .attr('class', 'm' + m + (n > 1 ? ' st' : ''))
          .attr('x1', 0)
          .attr('x2', 11)
          .attr('y1', yy)
          .attr('y2', yy)
      })
      x = 16
    }
    if (it.cross) {
      lg.append('path').attr('class', 'xmark').attr('d', 'M1,-5L10,4M10,-5L1,4')
      x = 16
    }
    lg.append('text')
      .attr('x', x)
      .attr('dy', '0.35em')
      .attr('class', it.cls || null)
      .text(it.text)
    if (it.warn) {
      const tx = x + textW(it.text, 13, 600) + 5
      lg.append('path')
        .attr('class', 'bdg')
        .attr('d', `M${tx + 5.5},-5.5L${tx + 11},4.5L${tx},4.5Z`)
    }
  }
}
/** an invisible, wider copy of a hop that names its medium(s) on hover */
function hopHit(g: V, base: Measured, rt: Route, a: Ref, b: Ref, sg: SegT) {
  // at a folded detail level a hop joins two places; name them, then who hands the message over
  const folded = realRef(sg.s.ref) !== a || realRef(sg.t.ref) !== b
  const tip = () => {
    const t = lines()
    t.strong(folded ? `${nm(sg.s.ref)} → ${nm(sg.t.ref)}` : `${a.name} → ${b.name}`)
    if (folded) t.div(null, `${a.name} hands it to ${b.name}`)
    t.div('tp', `Route ${rNum(rt)}${sg.pos ? ' · possible, nobody uses this link yet' : ''}`)
    for (const x of sg.ms)
      t.div(
        null,
        `${mName(x.m)}${x.n ? ' · ' + plural(x.n, 'message') : ''}${x.shadow ? ' · off-plan: one side is not set up for it' : ''}`
      )
    return t.out
  }
  g.append('path')
    .attr('class', 'rh')
    .attr('d', base.d)
    .on('enter', (ev) => tipShow(ev, tip()))
    .on('move', tipMove)
    .on('leave', tipHide)
}
/** a hop with several mediums is drawn as parallel strands, one per medium; the ball rides the centre line */
function strandPaths(
  g: V,
  s: TNode,
  t: TNode,
  ms: HopM[],
  pos: boolean,
  thin: boolean
): Measured | null {
  const d = pathFor(s, t, 0.9)
  if (!d) return null
  const k = ms.length,
    gap = thin ? 2.4 : 3.4
  g.append('path')
    .attr('class', 'case' + (thin ? ' thin' : ''))
    .attr('d', d)
    .style('stroke-width', ((thin ? 5 : 7) + (k - 1) * gap).toFixed(1))
  const base = measure(d)
  const cls = (x: HopM) =>
    'route' +
    (pos ? ' pos' : x.shadow ? ' sh' : '') +
    (thin ? ' thin' : '') +
    (k > 1 ? ' strand' : '') +
    ' m' +
    x.m
  if (k === 1) {
    g.append('path').attr('class', cls(ms[0])).attr('d', d)
    return base
  }
  const len = base.len,
    N = Math.max(10, Math.min(120, Math.round(len / 6))),
    pts: [number, number][] = []
  for (let i = 0; i <= N; i++) {
    const q = base.at((len * i) / N)
    pts.push([q.x, q.y])
  }
  const ln = line().curve(curveBasis)
  ms.forEach((x, j) => {
    const off = (j - (k - 1) / 2) * gap
    g.append('path')
      .attr('class', cls(x))
      .attr(
        'd',
        ln(
          pts.map((pp, i) => {
            const a = pts[Math.max(0, i - 1)],
              b = pts[Math.min(N, i + 1)],
              dx = b[0] - a[0],
              dy = b[1] - a[1],
              l = Math.hypot(dx, dy) || 1
            return [pp[0] - (dy / l) * off, pp[1] + (dx / l) * off] as [number, number]
          })
        ) || ''
      )
  })
  return base
}
/** a badge: a circle for one or two characters, a pill for a list ("5 · 8"), a diamond for a unit on the way */
const badgeSize = (lab: string, diamond?: boolean) => [
  diamond ? 16 : lab.length > 2 ? textW(lab, 12, 600) + 13 : lab.length > 1 ? 23 : 20,
  diamond ? 16 : 20,
]
function drawBadge(L: V, x: number, y: number, lab: string, cls: string, diamond?: boolean) {
  const [w] = badgeSize(lab, diamond)
  const bg = L.append('g')
    .attr('class', 'hopb' + (cls ? ' ' + cls : ''))
    .attr('transform', `translate(${x.toFixed(1)},${y.toFixed(1)})`)
  if (diamond) bg.append('path').attr('d', 'M0,-7L7,0L0,7L-7,0Z')
  else {
    if (lab.length > 2)
      bg.append('rect')
        .attr('x', (-w / 2).toFixed(1))
        .attr('y', -10)
        .attr('width', w.toFixed(1))
        .attr('height', 20)
        .attr('rx', 10)
    else bg.append('circle').attr('r', lab.length > 1 ? 11.5 : 10)
    bg.append('text').text(lab)
  }
}
/** the badges of the routes (or of a frame) on a track just inside the ring. Each one sits at its place's angle; badges
 * that would overlap spread out sideways along the ring, never inward into the middle, where the lines are read. A
 * badge moved off its place keeps a thin leader to it. A second track, one badge further in, is used only when one
 * track cannot hold them all. Returns the boxes they take */
function placeBadges(L: V, reqs: BadgeReq[]) {
  const boxes: Box[] = []
  if (!reqs.length) return boxes
  const Gm = G!,
    r1 = Math.max(26, Gm.r0 - 16)
  type It = BadgeReq & {
    w: number
    hgt: number
    a: number
    p: number
    r: number
    x?: number
    y?: number
  }
  const its: It[] = reqs
    .map((q) => {
      const [w, hgt] = badgeSize(q.lab, q.diamond)
      return { ...q, w, hgt, a: q.h.x, p: q.h.x, r: r1 }
    })
    .sort((x, y) => x.a - y.a)
  // half the angle a badge takes on a track of radius r: its width along the ring where the ring runs across, its
  // height where the ring runs up and down
  const half = (it: It, r: number) =>
    ((it.w / 2) * Math.abs(Math.cos(it.p)) + (it.hgt / 2) * Math.abs(Math.sin(it.p)) + 2.5) / r
  const spread = (list: It[], r: number) => {
    const n = list.length
    list.forEach((it) => {
      it.r = r
      it.p = it.a
    })
    for (let k = 0; k < 600 && n > 1; k++) {
      let moved = false
      for (let i = 0; i < n; i++) {
        const A = list[i],
          B = list[(i + 1) % n],
          d = B.p - A.p + (i === n - 1 ? TAU : 0),
          need = half(A, r) + half(B, r)
        if (d < need - 1e-6) {
          const s = (need - d) / 2
          A.p -= s
          B.p += s
          moved = true
        }
      }
      if (!moved) break
    }
  }
  const room = its.reduce((s, it) => s + 2 * half(it, r1), 0)
  if (its.length < 2 || room <= TAU * 0.8 || r1 < 80) spread(its, r1)
  else {
    spread(
      its.filter((_, i) => i % 2 === 0),
      r1
    )
    spread(
      its.filter((_, i) => i % 2 === 1),
      r1 - 26
    )
  }
  // leaders first, so the badges sit on top of them
  for (const it of its) {
    ;[it.x, it.y] = pt(it.r, it.p)
    if (Math.abs(it.p - it.a) * it.r > 5 || it.r < r1) {
      const [x0, y0] = pt(Gm.r0 - 6, it.a)
      L.append('line')
        .attr('class', 'blead')
        .attr('x1', x0.toFixed(1))
        .attr('y1', y0.toFixed(1))
        .attr('x2', it.x.toFixed(1))
        .attr('y2', it.y.toFixed(1))
    }
  }
  for (const it of its) {
    drawBadge(L, it.x!, it.y!, it.lab, it.cls, it.diamond)
    boxes.push([
      it.x! - it.w / 2 - 3,
      it.y! - it.hgt / 2 - 3,
      it.x! + it.w / 2 + 3,
      it.y! + it.hgt / 2 + 3,
    ])
  }
  return boxes
}

export function buildOverlay(): Overlay {
  const focus = V.root(),
    badges = V.root(),
    balls: Ball[] = []
  const out: Overlay = { focus: focus.el, badges: badges.el, balls }
  if (!G) return out
  if (S.lens === 'trace') {
    const rs = shownRoutes(),
      act = RT(),
      many = rs.length > 1,
      reqs: BadgeReq[] = []
    // every route asks for its badges first; placeBadges then lays them all out together round the ring
    const badge = (n: TNode, lab: string, small: boolean) => {
      const h = HN.get(n.id)
      if (!h) return
      reqs.push({ h, lab, cls: small ? 'sm' : '' })
    }
    const jobs: { g: V; items: HopItem[] }[] = []
    for (const rt of rs.filter((x) => x !== act).concat(rs.filter((x) => x === act))) {
      const isAct = rt === act,
        num = many ? String(rNum(rt)) : '',
        g2 = focus.append('g'),
        items: HopItem[] = [],
        ball: Measured[] = [],
        mids: TNode[] = []
      const stopLeaf: (TNode | null)[] = rt.stops.map((id) => {
        const x = refOf(id)
        return x ? (x.kind === 'person' ? leafOf(x) : visOf(x)) : null
      })
      let stopped = false,
        fail = false,
        stuck: Measured | null = null
      rt.legs.forEach((lg, li) => {
        const { v, seq, segs } = routeSegs(lg)
        if (!v || !seq.length) {
          stopped = true
          return
        }
        stopLeaf[li] = seq[0].n
        stopLeaf[li + 1] = seq[seq.length - 1].n
        if (v.kind === 'overlap') return
        if (v.kind === 'none') {
          const np =
            seq.length > 1
              ? overlayPath(g2, seq[0].n, seq[seq.length - 1].n, 'noroute' + (isAct ? '' : ' thin'))
              : null
          if (np)
            items.push({
              path: np,
              text:
                rt.legs.length > 1
                  ? `${LET[li]}${num} → ${LET[li + 1]}${num}: no route`
                  : 'no route possible',
              cls: 'w',
              cross: true,
            })
          if (!stopped) {
            fail = true
            if (!ball.length) stuck = np
          }
          stopped = true
          return
        }
        const its = segs.map((sg, j) => {
          const base = strandPaths(g2, sg.s, sg.t, sg.ms, sg.pos, !isAct),
            h = seq[j + 1].idx[0] - 1
          if (base) hopHit(g2, base, rt, v.nodes[h], v.nodes[h + 1], sg)
          return base
        })
        if (!stopped) ball.push(...its.filter((x): x is Measured => !!x))
        if (isAct) seq.slice(1, -1).forEach((e) => mids.push(e.n))
      })
      // one badge per place: at a folded level a place can be a stop and a step, or two steps ("1 · 2")
      const labs = new Map<string, { n: TNode; l: string[] }>(),
        put = (n: TNode | null, lab: string) => {
          if (!n) return
          const e = labs.get(n.id) || { n, l: [] }
          if (!e.l.includes(lab)) e.l.push(lab)
          labs.set(n.id, e)
        }
      stopLeaf.forEach((n, si) => put(n, LET[si] + num))
      mids.forEach((n, k) => put(n, String(k + 1)))
      for (const e of labs.values()) badge(e.n, e.l.join(' · '), !isAct)
      if (items.length) jobs.push({ g: g2, items })
      if (ball.length || stuck) balls.push({ paths: ball, stuck, label: num, act: isAct, fail })
    }
    const boxes = placeBadges(badges, reqs)
    for (const j of jobs) hopLabels(j.g, j.items, boxes)
    return out
  }
  if (S.lens === 'ooda') {
    drawOodaRing(focus, badges, balls)
    return out
  }
  if (S.lens !== 'gaps') return out
  // the gaps: dotted red lines between the places that hold their ends (a loop where one place holds both). Each end's
  // place carries a ▲ in its name (the labels layer, gapMarked); each gap in the panel names the two ends of its lines
  const it = currentGap(),
    shown = gapsDrawn()
  if (!it && !shown.length) return out
  const g = focus.append('g'),
    labels: HopItem[] = [],
    drawn = new Set<string>()
  // a gap: a dotted red line between two places with no route at all. With one picked, the others stay, faint and
  // unlabelled, so each ▲ still has its line
  const noRoute = (a: Ref, b: Ref, faint?: boolean) => {
    const s = gapEndVis(a, b),
      t = gapEndVis(b, a),
      k = [s.id, t.id].sort().join('|'),
      cls = faint ? 'missing dim thin' : 'missing'
    if (drawn.has(k)) return
    drawn.add(k)
    // both ends in one place at this level (a unit and its HQ inside one region): a dotted loop on that place
    labels.push({
      path: s === t ? loopPath(g, s, cls) : overlayPath(g, s, t, cls),
      text: faint ? '' : s === t ? 'gap inside' : 'no route',
      cls: 'w',
    })
  }
  for (const x of [...shown.filter((x) => it && x !== it), ...shown.filter((x) => !it || x === it)])
    gapEnds(x).forEach(([a, b]) => noRoute(a, b, !!it && x !== it))
  if (!it || isGap(it)) {
    hopLabels(
      g,
      labels.filter((l) => l.text)
    )
    return out
  }
  // connected, but worth a look: the links as they are, each in its channel's colour, dashed when off-plan; never in
  // the red of a gap, since they are not gaps
  const linkLines = (links: Link[]) =>
    linePairs(links).forEach((lp) =>
      labels.push({
        path: overlayPath(g, lp.s, lp.t, 'hot2' + (lp.L.shadow ? ' offp' : ''), lp.L.m),
        text: mName(lp.L.m) + (lp.L.shadow ? ' · off-plan' : ''),
        m: lp.L.m,
      })
    )
  // a unit and its HQ with no planned channel in common: the links they use, else the route they take through other
  // units, else (a gap) no route
  const hqLinks = (x: import('./types').HqItem) => {
    const links = x.u.people.flatMap((p) => p.adj.filter((L) => other(L, p).unit === x.h))
    if (links.length) linkLines(links)
    else if (x.route) linkLines(x.route.steps.slice(1).map((st) => st.L!))
    else noRoute(x.u, x.h)
  }
  if (it.kind === 'hq') hqLinks(it)
  else if (it.kind === 'shadow') linkLines(it.links)
  else if (it.kind === 'cut' || it.kind === 'gate')
    linePairs(it.p.adj).forEach((lp) =>
      labels.push({ path: overlayPath(g, lp.s, lp.t, 'hot2', lp.L.m), text: '' })
    )
  else if (it.kind === 'fix')
    it.items.forEach((x) => (x.kind === 'hq' ? hqLinks(x) : linkLines(x.links)))
  hopLabels(
    g,
    labels.filter((l) => l.text)
  )
  return out
}

/* the frame on the ring: every hop of every route in its band's colour, a ball running along each route in the
   direction the information goes, the stage number on each entity of the frame and ◇ on the units on the way */
function drawOodaRing(focus: V, badges: V, balls: Ball[]) {
  const R = OO_RES,
    Gm = G!
  if (!R) return
  const fo = ooFocusOn()
  for (const tr of R.trans)
    for (const rt of tr.routes) {
      if (rt.same) continue
      const on = !fo || ooTouches(rt, fo),
        g2 = focus.append('g').attr('class', on ? null : 'oo-dim'),
        ball: Measured[] = [],
        st = rt.r!.steps
      for (let i = 1; i < st.length; i++) {
        const a = leafOf(st[i - 1].p),
          b = leafOf(st[i].p)
        if (a === b) continue
        const ms: HopM[] = (st[i].Ls && st[i].Ls!.length ? st[i].Ls! : [st[i].L!]).map((L) => ({
          m: L.m,
          n: L.count,
          shadow: L.shadow,
        }))
        const base = strandPaths(g2, a, b, ms, false, !on)
        if (!base) continue
        ball.push(base)
        const pa: Person = st[i - 1].p,
          pb: Person = st[i].p,
          folded = realRef(a.ref) !== pa || realRef(b.ref) !== pb
        const tip = () => {
          const t = lines()
          t.strong(folded ? `${nm(a.ref)} → ${nm(b.ref)}` : `${pa.name} → ${pb.name}`)
          if (folded) t.div(null, `${pa.name} hands it to ${pb.name}`)
          t.div('tp', `${OO[rt.a]} → ${OO[rt.b]}: ${rt.s.x.name} → ${rt.t.x.name}`)
          for (const x of ms)
            t.div(
              null,
              `${mName(x.m)}${x.n ? ' · ' + plural(x.n, 'message') : ''}${x.shadow ? ' · off-plan' : ''}`
            )
          return t.out
        }
        g2.append('path')
          .attr('class', 'rh')
          .attr('d', base.d)
          .on('enter', (ev) => tipShow(ev, tip()))
          .on('move', tipMove)
          .on('leave', tipHide)
      }
      if (ball.length && on)
        balls.push({ paths: ball, stuck: null, label: '', act: false, fail: false })
    }
  // one badge per place on the ring: its stage number for an entity on the frame, ◇ for a unit on the way. Each has its
  // own place (a unit that also holds someone on the frame puts its ◇ on the place for its other people)
  const at = new Map<
    string,
    { n: TNode; ks: Set<number>; cut: boolean; dia: boolean; dcut: boolean }
  >()
  const put = (n: TNode | null | undefined, k: number, cut: boolean) => {
    if (!n) return
    const e = at.get(n.id) || { n, ks: new Set<number>(), cut: false, dia: false, dcut: false }
    if (k >= 0) {
      e.ks.add(k + 1)
      e.cut ||= cut
    } else {
      e.dia = true
      e.dcut ||= cut
    }
    at.set(n.id, e)
  }
  S.ooda.stages.forEach((ids, k) =>
    ids.forEach((id) => {
      const x = ooRef(id)
      if (x) put(x.kind === 'person' ? leafOf(x) : visOf(x), k, R.cuts.has(id))
    })
  )
  for (const d of R.dias.values()) put(T.rest.get(d.ent.id) || visOf(d.ent), -1, R.cuts.has(d.id))
  // each mark sits at the start of its place's name ("① Naval Region 2 HQ", "◇ KD Kedah"), where layout() kept room
  // for it, and the middle stays clear for the routes
  for (const e of at.values()) {
    const h = HN.get(e.n.id)
    if (!h) continue
    const stage = e.ks.size > 0,
      [x, y] = pt(Gm.rLabel + 9, h.x)
    const g3 = badges
      .append('g')
      .attr('class', 'hopb fm' + (stage ? '' : ' oo-rd') + ((stage ? e.cut : e.dcut) ? ' cut' : ''))
      .attr('transform', `translate(${x.toFixed(1)},${y.toFixed(1)})`)
    if (stage) {
      g3.append('circle').attr('r', 8)
      g3.append('text').text([...e.ks].sort().join('·'))
    } else g3.append('path').attr('d', 'M0,-6.5L6.5,0L0,6.5L-6.5,0Z')
  }
}
