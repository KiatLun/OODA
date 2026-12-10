/* The Structure lens: the organisation's reporting structure as a chart. It shows the tree the ring shows (the Detail
   level, the Services filter, what was opened or folded: computeTree), every entity a box under the box of the
   formation it is in. The upper levels spread out as a tree: a formation over a row of what is in it, the units in it
   stacked in one column with its HQ at their head. The lower levels hang under their formation as an indented list.
   The level where the tree gives way to the lists is the deepest that keeps the whole chart nearly as large on screen
   as it can be, and it stays while only an open or a fold changes the chart.

   The Frame tab's Structure frame draws part of the organisation instead: the entities and people put on it, under
   the formations above them up to the top, and nothing else, until + on a box shows everything in it. Like the DADR
   frame, it is worked out on the whole organisation: the Detail level and the Services filter do not apply there. It
   is kept between visits, as the DADR frame is, and can be copied as text.

   layoutOrg() is the layout alone, for any tree; computeStructure() lays out
   the tree on screen and works out what the selection lights: the boxes from the top down to it, the lines between
   them, and the HQs it reports to. */
import type { Entity, Ref } from '../core/types'
import { refOf, reportsTo } from './groups'
import { FIG, FULL, M, S, T, isSample, orgEmpty } from './state'
import { visOf } from './tree'
import { typeName } from './util'
import type { FrameKind, OrgFrame, PageModel, TNode } from './types'

/** a box's size */
export const BOX = { w: 224, h: 44 }
/** the margin the whole chart is fitted in, on screen: room for the key that floats over its top, and for the zoom
 * buttons over its foot */
export const MARGIN = { x: 24, top: 52, bottom: 52 }
const GX = 18, // between the columns of a row
  GY = 44, // from a formation down to its row: the line along the row runs halfway
  IND = 24, // a list's indent: its rail runs halfway in
  VG = 8, // between the boxes of a list
  RC = 7 // the lines' corners

type Mode = 'leaf' | 'list' | 'row'
/** a column of a row: one entity and what hangs under it, or the units of the formation stacked */
interface Col {
  items: LNode[]
  stack: boolean
  w: number
  h: number
  x: number
}
interface LNode {
  n: TNode
  kids: LNode[]
  mode: Mode
  w: number
  h: number
  x: number
  y: number
  cols: Col[]
}

/** a box on the chart: its top left corner, its depth, the box it hangs from, and the width of what hangs from it
 * (itself included: the room for its name when the chart is zoomed out) */
export interface OrgBox {
  id: string
  n: TNode
  x: number
  y: number
  depth: number
  parent: string | null
  w: number
}
/** a line from a formation's box down to a box under it */
export interface OrgTie {
  id: string
  s: string
  t: string
  d: string
}
export interface OrgLayout {
  /** the boxes, the top first, each formation before what is in it */
  boxes: OrgBox[]
  ties: OrgTie[]
  /** the chart's size */
  w: number
  h: number
  /** the first depth drawn as lists */
  cut: number
}

const build = (n: TNode): LNode => ({
  n,
  kids: (n.kids || []).map(build),
  mode: 'leaf',
  w: BOX.w,
  h: BOX.h,
  x: 0,
  y: 0,
  cols: [],
})

/* the room each part takes, from the bottom up: a box alone; a list (the box, then what is in it under it, indented);
   or a row (the box over its columns) */
function measure(l: LNode, d: number, cut: number) {
  l.cols = []
  if (!l.kids.length) {
    l.mode = 'leaf'
    l.w = BOX.w
    l.h = BOX.h
    return
  }
  for (const k of l.kids) measure(k, d + 1, cut)
  if (d >= cut || l.kids.every((k) => k.mode === 'leaf')) {
    l.mode = 'list'
    l.w = Math.max(BOX.w, IND + Math.max(...l.kids.map((k) => k.w)))
    l.h = BOX.h + l.kids.reduce((s, k) => s + VG + k.h, 0)
    return
  }
  l.mode = 'row'
  const leaves = l.kids.filter((k) => k.mode === 'leaf'),
    // an HQ showing what is in it (its people) is no box alone: it still heads the row
    hq = l.kids.find((k) => k.mode !== 'leaf' && isHq(k.n)),
    groups = l.kids.filter((k) => k.mode !== 'leaf' && k !== hq)
  const col = (items: LNode[], stack: boolean): Col => ({
    items,
    stack,
    w: stack ? IND + BOX.w : items[0].w,
    h: stack ? items.reduce((s, k) => s + k.h, 0) + VG * (items.length - 1) : items[0].h,
    x: 0,
  })
  // the units in it (its HQ first) stacked in one column, ahead of the formations in it
  l.cols = [
    ...(hq ? [col([hq], false)] : []),
    ...(leaves.length > 1 ? [col(leaves, true)] : leaves.map((k) => col([k], false))),
    ...groups.map((k) => col([k], false)),
  ]
  l.w = Math.max(BOX.w, span(l.cols))
  l.h = BOX.h + GY + Math.max(...l.cols.map((c) => c.h))
}
const span = (cols: Col[]) => cols.reduce((s, c) => s + c.w, 0) + GX * (cols.length - 1)
/** a formation's HQ: the unit of type hq in it */
const isHq = (n: TNode) => n.ref.kind === 'ent' && n.ref.type === 'hq' && !!n.ref.isUnit

/** put each box in the room measured for it: x0 and y0 are the top left corner of that room */
function place(l: LNode, x0: number, y0: number) {
  l.y = y0
  if (l.mode === 'leaf') {
    l.x = x0
    return
  }
  if (l.mode === 'list') {
    l.x = x0
    let y = y0 + BOX.h + VG
    for (const k of l.kids) {
      place(k, x0 + IND, y)
      y += k.h + VG
    }
    return
  }
  let x = x0 + (l.w - span(l.cols)) / 2
  const ky = y0 + BOX.h + GY
  for (const c of l.cols) {
    c.x = x
    if (c.stack) {
      let y = ky
      for (const k of c.items) {
        place(k, x + IND, y)
        y += k.h + VG
      }
    } else place(c.items[0], x, ky)
    x += c.w + GX
  }
  // the formation over its row: halfway between where its first and its last column hang
  const at = (c: Col) => (c.stack ? c.x + IND / 2 : c.items[0].x + BOX.w / 2)
  const mid = (at(l.cols[0]) + at(l.cols[l.cols.length - 1])) / 2
  l.x = Math.min(Math.max(mid - BOX.w / 2, x0), x0 + l.w - BOX.w)
}

/** a line through the points, each segment straight across or down, its corners rounded */
function path(pts: [number, number][]): string {
  const same = (a: number, b: number) => Math.abs(a - b) < 0.01
  const P: [number, number][] = []
  for (const p of pts) {
    const a = P[P.length - 1],
      b = P[P.length - 2]
    if (a && same(a[0], p[0]) && same(a[1], p[1])) continue
    // a point on the straight line between its neighbours is no corner
    if (
      a &&
      b &&
      ((same(b[0], a[0]) && same(a[0], p[0])) || (same(b[1], a[1]) && same(a[1], p[1])))
    )
      P.pop()
    P.push(p)
  }
  const f = (v: number) => +v.toFixed(1)
  let d = `M${f(P[0][0])},${f(P[0][1])}`
  for (let i = 1; i < P.length - 1; i++) {
    const [ax, ay] = P[i - 1],
      [bx, by] = P[i],
      [cx, cy] = P[i + 1]
    const l1 = Math.hypot(bx - ax, by - ay),
      l2 = Math.hypot(cx - bx, cy - by),
      r = Math.min(RC, l1 / 2, l2 / 2)
    d +=
      `L${f(bx - ((bx - ax) / l1) * r)},${f(by - ((by - ay) / l1) * r)}` +
      `Q${f(bx)},${f(by)} ${f(bx + ((cx - bx) / l2) * r)},${f(by + ((cy - by) / l2) * r)}`
  }
  const z = P[P.length - 1]
  return d + `L${f(z[0])},${f(z[1])}`
}

/* the lines: from a formation down its rail to each box of its list; or down to the line along its row, then down to
   each column (and down a stacked column's rail to each unit in it) */
function tieAll(l: LNode, out: OrgTie[]) {
  const pb = l.y + BOX.h,
    pc = l.x + BOX.w / 2
  const tie = (k: LNode, pts: [number, number][]) =>
    out.push({ id: l.n.id + '>' + k.n.id, s: l.n.id, t: k.n.id, d: path(pts) })
  if (l.mode === 'list') {
    const rx = l.x + IND / 2
    for (const k of l.kids)
      tie(k, [
        [rx, pb],
        [rx, k.y + BOX.h / 2],
        [k.x, k.y + BOX.h / 2],
      ])
  } else if (l.mode === 'row') {
    const by = pb + GY / 2
    for (const c of l.cols)
      for (const k of c.items) {
        if (c.stack) {
          const rx = c.x + IND / 2,
            ky = k.y + BOX.h / 2
          tie(k, [
            [pc, pb],
            [pc, by],
            [rx, by],
            [rx, ky],
            [k.x, ky],
          ])
        } else {
          const kc = k.x + BOX.w / 2
          tie(k, [
            [pc, pb],
            [pc, by],
            [kc, by],
            [kc, k.y],
          ])
        }
      }
  }
  for (const k of l.kids) tieAll(k, out)
}

/** lay out a tree in the room given (w by h at zoom 1); the depth the lists start at is chosen, unless given */
export function layoutOrg(root: TNode, room: { w: number; h: number }, cut?: number): OrgLayout {
  const L = build(root)
  let deepest = 0
  const walk = (l: LNode, d: number) => {
    if (d > deepest) deepest = d
    for (const k of l.kids) walk(k, d + 1)
  }
  walk(L, 0)
  if (cut == null) {
    // how large the whole chart shows with the lists starting at each depth; the deepest nearly as large as the best
    const scale: number[] = []
    for (let c = 1; c <= Math.max(1, deepest); c++) {
      measure(L, 0, c)
      scale.push(Math.min(1, room.w / L.w, room.h / L.h))
    }
    const best = Math.max(...scale)
    cut = 1
    scale.forEach((s, i) => {
      if (s >= best * 0.9) cut = i + 1
    })
  }
  measure(L, 0, cut)
  place(L, 0, 0)
  const boxes: OrgBox[] = [],
    ties: OrgTie[] = []
  const emit = (l: LNode, d: number, parent: string | null) => {
    boxes.push({ id: l.n.id, n: l.n, x: l.x, y: l.y, depth: d, parent, w: l.w })
    for (const k of l.kids) emit(k, d + 1, l.n.id)
  }
  emit(L, 0, null)
  tieAll(L, ties)
  return { boxes, ties, w: L.w, h: L.h, cut }
}

/* ---------- the Frame tab's Structure frame: what was put on it, under the formations above it ---------- */
/** what x is in: the unit a person is in, the formation an entity is in */
const above = (x: Ref): Ref | null => (x.kind === 'person' ? x.unit : x.parent)
/** x is somewhere under the entity with this id */
export function inside(x: Ref, id: string) {
  for (let n = above(x); n; n = above(n)) if (n.id === id) return true
  return false
}
/** the Frame tab shows its Structure frame: the chart of what was put on it */
export const orgFrame = () => S.lens === 'ooda' && S.fkind === 'structure'
/** the chart is on screen: the whole organisation in the Structure tab, or the Frame tab's Structure frame */
export const orgOn = () => S.lens === 'structure' || orgFrame()
/** what is on the Structure frame (the Frame tab works on the whole organisation, which holds all of it) */
export const onlyRefs = (): Ref[] =>
  [...S.org.only].map((id) => refOf(id)).filter((x): x is Ref => !!x)

const orgKey = () => 'oa4-orgframe:' + (FULL ? FULL.name : '')
/** keep the Structure frame for the next visit, as the DADR frame is kept */
export function orgSave() {
  try {
    localStorage.setItem(
      orgKey(),
      JSON.stringify({ title: S.org.title, on: [...S.org.only], open: [...S.org.open] })
    )
  } catch {
    /* storage can be switched off; the frame still works for this visit */
  }
}
/** the Structure frame kept from the last visit, less what is no longer in the organisation (v: the count of changes
 * it carries on from) */
export function orgRestore(v: number): OrgFrame | null {
  const known = (id: unknown): id is string =>
    typeof id === 'string' && !!FULL && (FULL.ents.has(id) || FULL.people.has(id))
  try {
    const x = JSON.parse(localStorage.getItem(orgKey()) || 'null')
    if (!x || !Array.isArray(x.on)) return null
    return {
      ...orgEmpty(v),
      title: String(x.title || 'Untitled frame').slice(0, 120),
      only: new Set(x.on.filter(known)),
      open: new Set((Array.isArray(x.open) ? x.open : []).filter(known)),
    }
  } catch {
    return null
  }
}
const KIND_KEY = 'oa4-fkind'
/** the kind of frame the Frame tab showed last */
export function kindRestore(): FrameKind {
  try {
    return localStorage.getItem(KIND_KEY) === 'structure' ? 'structure' : 'dadr'
  } catch {
    return 'dadr'
  }
}
export function kindSave() {
  try {
    localStorage.setItem(KIND_KEY, S.fkind)
  } catch {
    /* the kind holds for this visit */
  }
}

/** the tree the Structure frame draws from the top down: what is on it and the formations above, and everything in
 * the boxes opened there (the entities in a formation, the people in a unit) */
export function onlyTree(top: Entity, picks: Ref[], open: ReadonlySet<string>): TNode {
  const need = new Set<string>()
  for (const x of picks) for (let n: Ref | null = x; n; n = above(n)) need.add(n.id)
  const mk = (x: Ref): TNode => {
    const n: TNode = { id: x.id, ref: x }
    if (x.kind === 'person') return n
    const all: Ref[] = x.kids.length ? x.kids : x.people
    const kids = open.has(x.id) ? all : all.filter((k) => need.has(k.id))
    if (kids.length) n.kids = kids.map(mk)
    return n
  }
  return mk(top)
}

/** the Structure frame as text, to paste into a report: its title, then its chart as an indented list, with what was
 * put on the frame marked */
export function orgText() {
  const picks = onlyRefs(),
    on = new Set(picks.map((p) => p.id))
  const out = [
    'Structure frame: ' + S.org.title,
    `${(FULL || M).name}${isSample ? ' (sample, fictional people and traffic)' : ''}`,
    '',
  ]
  const walk = (n: TNode, d: number) => {
    const x = n.ref
    out.push(
      `${'  '.repeat(d)}- ${x.name} · ${x.kind === 'person' ? x.role || 'Person' : typeName(x)}${on.has(x.id) ? ' (on the frame)' : ''}`
    )
    for (const k of n.kids || []) walk(k, d + 1)
  }
  if (picks.length) walk(onlyTree(M.root, picks, S.org.open), 0)
  else out.push('- (nothing on the frame yet)')
  return out.join('\n')
}

/* ---------- the chart on screen ---------- */
export interface OrgChart extends OrgLayout {
  /** what the view keeps to (the model, the Detail level or the picks, the room): when it changes, the chart is put
   * back in view */
  key: string
  /** the box that holds the selection; the boxes from the top down to it; the boxes of the HQs it reports to */
  held: string | null
  on: Set<string>
  rep: Set<string>
  /** the Structure frame (not the whole organisation); what was put on it; every box on the chart */
  only: boolean
  picks: Set<string>
  ids: Set<string>
  /** the chart's version, for the components that memoise on it */
  sv: number
}
export let ORG: OrgChart = {
  boxes: [],
  ties: [],
  w: 0,
  h: 0,
  cut: 1,
  key: '',
  held: null,
  on: new Set(),
  rep: new Set(),
  only: false,
  picks: new Set(),
  ids: new Set(),
  sv: 0,
}
let lastM: PageModel | null = null,
  mN = 0

/** lay out on screen the tree the Detail level shows (computeScene builds it first), or the Structure frame, and light
 * the selection's reporting line */
export function computeStructure() {
  if (M !== lastM) {
    lastM = M
    mN++
  }
  const room = {
    w: Math.max(240, FIG.W - 2 * MARGIN.x),
    h: Math.max(200, FIG.H - MARGIN.top - MARGIN.bottom),
  }
  const only = orgFrame(),
    picks = only ? onlyRefs() : []
  const key = `${mN}|${only ? 'only' + S.org.v : S.base}|${Math.round(room.w)}x${Math.round(room.h)}`
  const lay = layoutOrg(
    only ? onlyTree(M.root, picks, S.org.open) : T.root,
    room,
    key === ORG.key ? ORG.cut : undefined
  )
  const ids = new Set(lay.boxes.map((b) => b.id))
  let held: string | null = null
  const on = new Set<string>(),
    rep = new Set<string>()
  const x = refOf(S.sel)
  if (x) {
    if (only) {
      // the box of the selection, or of the formation it is in on the chart
      let n: Ref | null = x
      while (n && !ids.has(n.id)) n = above(n)
      held = n ? n.id : null
    } else held = visOf(x).id
    const up = new Map(lay.boxes.map((b) => [b.id, b.parent]))
    for (let id: string | null | undefined = held; id; id = up.get(id)) on.add(id)
    for (let h = reportsTo(x); h; h = reportsTo(h)) if (ids.has(h.id)) rep.add(h.id)
  }
  ORG = {
    ...lay,
    key,
    held,
    on,
    rep,
    only,
    picks: new Set(picks.map((p) => p.id)),
    ids,
    sv: ORG.sv + 1,
  }
}
