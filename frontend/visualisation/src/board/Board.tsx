/* The DADR board, drawn with xyflow. The four stages are laid out by the browser, as OA-4 laid them out: a grid of
   four (Assess and Decide on top, Detect and Respond under them), each stage's boxes wrapping in rows. The boxes are
   laid out there as hidden copies (.oo-ph), and each box is then an xyflow node at the place its copy took, with its
   size. Each stretch of a route is an xyflow edge between two nodes, one strand per channel with an arrow at the end;
   each unit on the way that is not on the board (◇) is a node placed where its routes pass, clear of the boxes and
   the stage headers. A box dragged to another stage moves there.

     under the flow   the stages: their backgrounds (lit while a box is dragged over one) and the "Empty" notes
     the flow         z 0 the routes (edges), z 2 the boxes, z 3 the ◇ and the no-route stubs
     over the flow    the stage headers with their search boxes (their lists cover the boxes), the ◇ details, the tip

   Flow coordinates are the board's own pixels (its padding box), at zoom 1; the board does not pan or zoom. */
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent as RMouseEvent,
} from 'react'
import {
  Handle,
  Position,
  ReactFlow,
  ViewportPortal,
  type Edge,
  type EdgeProps,
  type EdgeTypes,
  type Node,
  type NodeChangeset,
  type NodeHandle,
  type NodeProps,
  type NodeTypes,
} from '@xyflow/react'
import { act } from '../app/actions'
import { FLOW_PRO, OO } from '../app/consts'
import { gAbbr, gShort, mName } from '../app/groups'
import {
  computeOoda,
  ooCount,
  ooFocusOn,
  ooName,
  ooRef,
  ooStageOf,
  ooSub,
  ooTouches,
} from '../app/ooda'
import { M, OO_RES, S, useApp, type TipLine } from '../app/state'
import { tipHide, tipMove, tipShow } from '../app/tips'
import { hiddenStop } from '../app/trace'
import { TAU, fitText, plural, textW } from '../app/util'
import type { FrameRoute } from '../core/engine'
import type { OoDia, OoRes } from '../app/types'
import { Combo } from '../ui/Combo'
import { Tip } from '../ui/Tip'

/* ---------- where the browser put things ---------- */
interface Rect {
  x: number
  y: number
  w: number
  h: number
  cx: number
  cy: number
}
interface Lay {
  W: number
  H: number
  boxes: Map<string, Rect>
  stages: Rect[]
  heads: Rect[]
  sig: string
}

/** the boxes' hidden copies, the stages and their headers, in the board's own pixels; null while the board is hidden */
function readLay(bd: HTMLElement): Lay | null {
  const W = bd.clientWidth,
    H = bd.clientHeight
  if (!W || !H) return null
  const br = bd.getBoundingClientRect(),
    ox = br.left + bd.clientLeft,
    oy = br.top + bd.clientTop
  const sig: string[] = [W.toFixed(1), H.toFixed(1)]
  const rect = (e: Element | null): Rect => {
    if (!e) return { x: 0, y: 0, w: 0, h: 0, cx: 0, cy: 0 }
    const r = e.getBoundingClientRect(),
      x = r.left - ox,
      y = r.top - oy
    sig.push(x.toFixed(1), y.toFixed(1), r.width.toFixed(1), r.height.toFixed(1))
    return { x, y, w: r.width, h: r.height, cx: x + r.width / 2, cy: y + r.height / 2 }
  }
  const boxes = new Map<string, Rect>()
  bd.querySelectorAll<HTMLElement>('.oo-ph').forEach((e) => {
    const id = e.dataset.ph!
    sig.push(id)
    boxes.set(id, rect(e))
  })
  const stages = [0, 1, 2, 3].map((k) => rect(bd.querySelector(`.oo-st[data-k="${k}"]`)))
  const heads = [0, 1, 2, 3].map((k) => rect(bd.querySelector(`.oo-st[data-k="${k}"] .oo-sh`)))
  return { W, H, boxes, stages, heads, sig: sig.join(',') }
}

/* ---------- what to draw: the ◇, the routes and the no-route stubs ---------- */
type DiaAt = {
  d: OoDia
  x: number
  y: number
  left: boolean
  name: string
  cut: boolean
  dim: boolean
  on: boolean
}
interface Strand {
  d: string
  cls: string
  marker: string
}
type SegAt = {
  key: string
  src: string
  tgt: string
  strands: Strand[]
  hit: string
  tip: TipLine[]
}
interface Geo {
  dias: DiaAt[]
  segs: SegAt[]
  stubs: { d: string; bar: string }[]
  pos: Map<string, { x: number; y: number }>
}
type P = { x: number; y: number }
type End = { r: Rect } | { p: P }

function boardGeo(R: OoRes, lay: Lay): Geo {
  const { W, H, boxes } = lay,
    o = S.ooda
  // ◇: on the line from the route's first box to its last, as far along as it is along the route; then out of the
  // boxes and the headers, and away from each other, on whichever side its name has room
  const pos = new Map<string, P>()
  for (const d of R.dias.values()) {
    let sx = 0,
      sy = 0,
      n = 0
    for (const rt of d.routes) {
      const A = boxes.get(rt.s.id),
        B = boxes.get(rt.t.id)
      if (!A || !B) continue
      const f = rt.nodes.findIndex((x) => x.id === d.id) / (rt.nodes.length - 1)
      sx += A.cx + (B.cx - A.cx) * f
      sy += A.cy + (B.cy - A.cy) * f
      n++
    }
    if (n) pos.set(d.id, { x: sx / n, y: sy / n })
  }
  const obst: number[][] = [...boxes.values()]
    .map((r) => [r.x - 8, r.y - 8, r.x + r.w + 8, r.y + r.h + 8])
    .concat(
      lay.heads.filter((r) => r.w).map((r) => [r.x - 4, r.y - 4, r.x + r.w + 4, r.y + r.h + 4])
    )
  const clashes = (a: number[]) =>
    obst.some((b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1])
  const focus = ooFocusOn(),
    lit = (rt: FrameRoute) => !focus || ooTouches(rt, focus)
  const placed = new Map<string, DiaAt>()
  for (const d of [...R.dias.values()]
    .filter((x) => pos.has(x.id))
    .sort((a, b) => b.routes.length - a.routes.length)) {
    const p0 = pos.get(d.id)!,
      e = d.ent
    const raw = e.kind === 'ent' && e.short && e.name.length > 18 ? e.short : e.name,
      name = fitText(raw, 150, 12.5),
      w = textW(name, 12.5)
    let best: { x: number; y: number; left: boolean } | null = null
    for (let rad = 0; rad <= 240 && !best; rad += 8) {
      const n = rad ? Math.max(8, Math.round(rad / 3)) : 1
      for (let i = 0; i < n && !best; i++) {
        const an = (i / n) * TAU + 1.5708,
          x = p0.x + Math.cos(an) * rad,
          y = p0.y + Math.sin(an) * rad
        if (y < 12 || y > H - 12) continue
        for (const left of [false, true]) {
          const fp = left
            ? [x - 14 - w, y - 10, x + 10, y + 10]
            : [x - 10, y - 10, x + 14 + w, y + 10]
          if (fp[0] < 2 || fp[2] > W - 2 || clashes(fp)) continue
          best = { x, y, left }
          obst.push(fp)
          break
        }
      }
    }
    if (!best) best = { x: p0.x, y: p0.y, left: p0.x + 14 + w > W }
    pos.set(d.id, { x: best.x, y: best.y })
    placed.set(d.id, {
      d,
      ...best,
      name,
      cut: R.cuts.has(d.id),
      dim: !d.routes.some(lit),
      on: o.dia === d.id,
    })
  }
  // placed busiest first, drawn in the frame's own order (as OA-4 drew them)
  const dias = [...R.dias.keys()].map((id) => placed.get(id)).filter((x): x is DiaAt => !!x)

  // each stretch between two places: from the edge of one to the edge of the other, bent a little, one strand per
  // channel side by side
  const end = (id: string): End | null =>
    boxes.has(id) ? { r: boxes.get(id)! } : pos.has(id) ? { p: pos.get(id)! } : null
  const ctr = (N: End): P => ('p' in N ? N.p : { x: N.r.cx, y: N.r.cy })
  const edgeOf = (N: End, to: P): P => {
    if ('p' in N) {
      const dx = to.x - N.p.x,
        dy = to.y - N.p.y,
        l = Math.hypot(dx, dy) || 1
      return { x: N.p.x + (dx / l) * 10, y: N.p.y + (dy / l) * 10 }
    }
    const r = N.r,
      dx = to.x - r.cx,
      dy = to.y - r.cy
    const s = Math.min(
      dx ? (r.w / 2 + 4) / Math.abs(dx) : Infinity,
      dy ? (r.h / 2 + 4) / Math.abs(dy) : Infinity
    )
    return { x: r.cx + dx * s, y: r.cy + dy * s }
  }
  const f1 = (n: number) => n.toFixed(1)
  const segs: SegAt[] = []
  for (const sg of R.segs.values()) {
    const A = end(sg.a),
      B = end(sg.b)
    if (!A || !B) continue
    const ca = ctr(A),
      cb = ctr(B),
      p0 = edgeOf(A, cb),
      p1 = edgeOf(B, ca)
    const dx = p1.x - p0.x,
      dy = p1.y - p0.y,
      l = Math.hypot(dx, dy) || 1,
      nx = -dy / l,
      ny = dx / l
    const bend = Math.min(26, l * 0.12) * (sg.a < sg.b ? 1 : -1)
    const ms: (number | null)[] = sg.same ? [null] : [...sg.ms.keys()],
      on = sg.routes.some(lit)
    const strands = ms.map((m, j): Strand => {
      const off = (j - (ms.length - 1) / 2) * 3.4,
        a = { x: p0.x + nx * off, y: p0.y + ny * off },
        b = { x: p1.x + nx * off, y: p1.y + ny * off }
      return {
        d: `M${f1(a.x)},${f1(a.y)}Q${f1((a.x + b.x) / 2 + nx * bend)},${f1((a.y + b.y) / 2 + ny * bend)} ${f1(b.x)},${f1(b.y)}`,
        cls:
          'oo-seg' +
          (m == null ? ' in' : ' m' + m) +
          (sg.shadow && m != null ? ' sh' : '') +
          (on ? '' : ' dim'),
        marker: `url(#${m == null ? 'ooa-in' : 'ooa' + m})`,
      }
    })
    const tip: TipLine[] = [
      { tag: 'strong', text: `${ooName(sg.a)} → ${ooName(sg.b)}` },
      {
        tag: 'div',
        cls: 'tp',
        text: sg.same
          ? 'One is inside the other'
          : [
              ...new Set(
                sg.routes.map((rt) => `${OO[rt.a]} → ${OO[rt.b]}: ${rt.s.x.name} → ${rt.t.x.name}`)
              ),
            ].join('; '),
      },
      ...[...sg.ms].map(
        ([m, n]): TipLine => ({
          tag: 'div',
          text: `${mName(m)} · ${plural(n, 'message')}${sg.shadow ? ' · off-plan' : ''}`,
        })
      ),
    ]
    segs.push({
      key: sg.key,
      src: nodeId(sg.a, boxes),
      tgt: nodeId(sg.b, boxes),
      strands,
      hit: strands[Math.floor((ms.length - 1) / 2)].d,
      tip,
    })
  }

  // no route: a short dashed stub from the box towards the stage it cannot reach, ending in a bar
  const stubs: Geo['stubs'] = []
  for (const x of R.nr) {
    const A = boxes.get(x.id),
      T = lay.stages[x.other]
    if (!A || !T || !T.w) continue
    const dx = T.cx - A.cx,
      dy = T.cy - A.cy,
      l = Math.hypot(dx, dy) || 1,
      ux = dx / l,
      uy = dy / l
    const p0 = edgeOf({ r: A }, { x: T.cx, y: T.cy }),
      p1 = { x: p0.x + ux * 22, y: p0.y + uy * 22 }
    stubs.push({
      d: `M${f1(p0.x)},${f1(p0.y)}L${f1(p1.x)},${f1(p1.y)}`,
      bar: `M${f1(p1.x - uy * 6)},${f1(p1.y + ux * 6)}L${f1(p1.x + uy * 6)},${f1(p1.y - ux * 6)}`,
    })
  }
  return { dias, segs, stubs, pos }
}
const nodeId = (id: string, boxes: Map<string, Rect>) => (boxes.has(id) ? 'b:' + id : 'd:' + id)

/* ---------- the nodes and edges ---------- */
type BoxNodeT = Node<{ id: string }, 'oobox'>
type DiaNodeT = Node<DiaAt, 'oodia'>
type FlowNode = BoxNodeT | DiaNodeT
type SegEdgeT = Edge<SegAt, 'ooseg'>

/* xyflow draws an edge only between handles: every node has one of each kind, hidden. Every node also comes with its
   size already measured (the slot the browser laid out for it), so xyflow never treats one as not yet drawn, even
   when the node is made afresh mid-drag */
const HANDLES: NodeHandle[] = [
  { type: 'source', position: Position.Top, x: 0, y: 0, width: 1, height: 1 },
  { type: 'target', position: Position.Top, x: 0, y: 0, width: 1, height: 1 },
]
const Hidden = () => (
  <>
    <Handle type='source' position={Position.Top} className='hh' isConnectable={false} />
    <Handle type='target' position={Position.Top} className='hh' isConnectable={false} />
  </>
)

/** a box: the entity, what it is, why it is marked (cut point, no route, unavailable), and its buttons. The same
 * markup is the hidden copy the browser lays out (ph) and the box the analyst sees and drags; the copy's buttons are
 * bare (no data-act, no label), so the page and its tests find each button once */
function BoxBody({ id, R, ph }: { id: string; R: OoRes | null; ph?: boolean }) {
  const o = S.ooda,
    x = ooRef(id)
  const own = ph
    ? { 'data-ph': id, 'aria-hidden': true, inert: true }
    : {
        'data-id': id,
        tabIndex: 0,
        role: 'button',
        'aria-pressed': o.sel === id,
        onKeyDown: (ev: KeyboardEvent<HTMLDivElement>) => {
          if ((ev.key === 'Enter' || ev.key === ' ') && ev.target === ev.currentTarget) {
            ev.preventDefault()
            act.ooBox(id)
          }
        },
      }
  /* a button in the box: it acts, and the box neither drags nor takes the click as its own */
  const btn = (cls: string, text: string, fn: () => void, attrs: Record<string, string>) =>
    ph ? (
      <button type='button' className={cls} tabIndex={-1}>
        {text}
      </button>
    ) : (
      <button
        type='button'
        className={cls + ' nodrag'}
        {...attrs}
        onClick={(ev: RMouseEvent) => {
          ev.stopPropagation()
          fn()
        }}
      >
        {text}
      </button>
    )
  const base = ph ? 'oob oo-ph' : 'oob oo-box'
  if (!x) {
    const h = hiddenStop(id),
      nmx = h ? h.name : id,
      g = h && h.g
    return (
      <div className={base + ' hid'} {...own} title={ph ? undefined : `${nmx}: not on the chart`}>
        <b>{nmx}</b>
        <span className='bs'>{g ? `in ${gShort(g)}, not on the chart` : 'not in this data'}</span>
        {g &&
          btn('pk sh', 'Show ' + gAbbr(g), () => act.gshow(g.id), {
            'data-act': 'gshow',
            'data-g': g.id,
          })}
        {btn('x', '×', () => act.ooDel(id), {
          'data-act': 'oo-del',
          'data-id': id,
          'aria-label': `Take ${nmx} out of the frame`,
        })}
      </div>
    )
  }
  const cut = !!R && R.cuts.has(id),
    sub = ooSub(x),
    gone = o.out.has(id)
  const nr = R ? R.nr.filter((n) => n.id === id).map((n) => `no route ${n.dir} ${OO[n.other]}`) : []
  const title = `${x.name} · ${sub}${gone ? ' · unavailable in this what-if' : ''}${cut ? ' · cut point: every route of a pair needs it' : ''}${nr.length ? ' · ' + nr.join(', ') : ''}`
  return (
    <div
      className={base + (cut ? ' cut' : '') + (nr.length ? ' nr' : '') + (gone ? ' outd' : '')}
      {...own}
      title={ph ? undefined : title}
    >
      <b>{x.name}</b>
      <span className='bs'>
        {gone ? (
          <>
            <span className='ct'>unavailable</span> ·{' '}
          </>
        ) : cut ? (
          <>
            <span className='ct'>cut point</span> ·{' '}
          </>
        ) : null}
        {sub}
      </span>
      {nr.map((t, i) => (
        <span key={i} className='nrt'>
          {t}
        </span>
      ))}
      {gone &&
        btn('pk sm back', 'Bring back', () => act.ooUnout(id), {
          'data-act': 'oo-unout',
          'data-id': id,
        })}
      {btn('x', '×', () => act.ooDel(id), {
        'data-act': 'oo-del',
        'data-id': id,
        'aria-label': `Take ${x.name} out of the frame`,
      })}
    </div>
  )
}

const BoxNode = memo(function BoxNode({ data }: NodeProps<BoxNodeT>) {
  useApp((s) => s.v)
  return (
    <>
      <BoxBody id={data.id} R={OO_RES} />
      <Hidden />
    </>
  )
})

/** a unit on the way: its ◇ and its name, on the side the layout found room on */
const DiaNode = memo(function DiaNode({ data }: NodeProps<DiaNodeT>) {
  const { d, left, name, cut, dim, on } = data
  return (
    <>
      <svg className='oo-dsv' width={16} height={16}>
        <g
          className={'oo-dia' + (cut ? ' cut' : '') + (dim ? ' dim' : '') + (on ? ' on' : '')}
          transform='translate(8,8)'
          data-dia={d.id}
          tabIndex={0}
          role='button'
          aria-pressed={on}
          aria-label={`${d.ent.name}: on the way, not on the board${cut ? ', cut point' : ''}`}
          onKeyDown={(ev) => {
            if (ev.key === 'Enter' || ev.key === ' ') {
              ev.preventDefault()
              act.ooDia(d.id)
            }
          }}
        >
          <path d='M0,-8L8,0L0,8L-8,0Z' />
          <text x={left ? -12 : 12} y={0} dy='0.35em' textAnchor={left ? 'end' : 'start'}>
            {name}
          </text>
        </g>
      </svg>
      <Hidden />
    </>
  )
})

/** a stretch of the routes between two places: a strand per channel (dashed when off-plan; dotted grey when one
 * place is inside the other), an arrow where the information goes, and a wider invisible line for the tip */
const SegEdge = memo(function SegEdge({ data }: EdgeProps<SegEdgeT>) {
  const { strands, hit, tip } = data!
  return (
    <g>
      {strands.map((s, j) => (
        <path key={j} className={s.cls} d={s.d} markerEnd={s.marker} />
      ))}
      <path
        className='oo-hit'
        d={hit}
        onPointerEnter={(ev) => tipShow(ev, tip, 'board')}
        onPointerMove={tipMove}
        onPointerLeave={tipHide}
      />
    </g>
  )
})

const nodeTypes: NodeTypes = { oobox: BoxNode, oodia: DiaNode }
const edgeTypes: EdgeTypes = { ooseg: SegEdge }

/* ---------- the stages ---------- */
function Stage({ k, R, drop }: { k: number; R: OoRes | null; drop: boolean }) {
  const ids = S.ooda.stages[k]
  return (
    <section
      className={'oo-st' + (drop ? ' drop' : '')}
      data-k={k}
      aria-label={`Stage ${k + 1}, ${OO[k]}`}
    >
      <div className='oo-sh'>
        <span className='oo-n' aria-hidden='true'>
          {k + 1}
        </span>
        <b>{OO[k]}</b>
        <span className='cnt'>{plural(ids.length, 'entity', 'entities')}</span>
        <Combo
          id={'oo-q' + k}
          label={'Add to ' + OO[k]}
          placeholder='Add…'
          type='text'
          data={{ 'data-oo': String(k) }}
          onChoose={(id) => act.ooAdd(id, k)}
        />
      </div>
      <div className='oo-boxes'>
        {ids.length ? (
          ids.map((id) => <BoxBody key={id} id={id} R={R} ph />)
        ) : (
          <p className='oo-empty'>Empty. Search above to add to this stage.</p>
        )}
      </div>
    </section>
  )
}

/** a ◇'s details, next to it: what it is, the routes it is on, and what to do with it */
function DiaPop({ R, d, at, W, H }: { R: OoRes; d: OoDia; at: P; W: number; H: number }) {
  const ref = useRef<HTMLDivElement>(null),
    x = d.ent,
    cuts = R.cuts.get(d.id) || []
  const pairs = (rts: FrameRoute[]) => [
    ...new Set(rts.map((rt) => `${rt.s.x.name} → ${rt.t.x.name}`)),
  ]
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const pw = el.offsetWidth,
      ph = el.offsetHeight
    let px = at.x + 16
    if (px + pw > W - 6) px = at.x - pw - 16
    const py = at.y - 20
    el.style.transform = `translate(${Math.max(6, Math.min(px, W - pw - 6)).toFixed(0)}px,${Math.max(6, Math.min(py, H - ph - 6)).toFixed(0)}px)`
  })
  return (
    <div className='oo-pop' role='dialog' aria-label={x.name} ref={ref}>
      <button
        type='button'
        className='x'
        data-act='oo-diax'
        aria-label='Close'
        onClick={act.ooDiaX}
      >
        ×
      </button>
      <b>{x.name}</b>
      <p className='sub'>{ooSub(x)}</p>
      <p className='sub'>On the way: {pairs(d.routes).join('; ')}.</p>
      {cuts.length > 0 && (
        <p className='warnt'>Cut point: every route of {pairs(cuts).join('; ')} needs it.</p>
      )}
      <div className='oo-put'>
        <span>Put it in</span>
        {OO.map((s, k) => (
          <button
            type='button'
            key={k}
            data-act='oo-put'
            data-id={x.id}
            data-k={k}
            onClick={() => act.ooPut(x.id, k)}
          >
            {k + 1} {s}
          </button>
        ))}
      </div>
      <div className='oo-put'>
        <button type='button' data-act='oo-out' data-id={x.id} onClick={() => act.ooOut(x.id)}>
          Try without it
        </button>
        <button
          type='button'
          className='lnk'
          data-act='sel'
          data-id={x.id}
          onClick={() => act.sel(x.id)}
        >
          Details
        </button>
      </div>
    </div>
  )
}

/** the arrowheads, one per channel (in its colour) and a grey one for "one is inside the other" */
function Markers() {
  const mk = (id: string, cls: string | undefined, fill: string) => (
    <marker
      key={id}
      id={id}
      viewBox='0 0 10 10'
      refX={8}
      refY={5}
      markerWidth={9}
      markerHeight={9}
      markerUnits='userSpaceOnUse'
      orient='auto'
    >
      <path d='M0,0.5L10,5L0,9.5z' className={cls} style={{ fill }} />
    </marker>
  )
  return (
    <svg className='oo-defs' width={0} height={0} aria-hidden='true'>
      <defs>
        {M.mediums.map((_, i) => mk('ooa' + i, 'm' + i, 'var(--mc)'))}
        {mk('ooa-in', undefined, 'var(--ink3)')}
      </defs>
    </svg>
  )
}

const pointOf = (ev: MouseEvent | TouchEvent) => {
  const t = 'changedTouches' in ev ? ev.changedTouches[0] : ev
  return t ? { x: t.clientX, y: t.clientY } : null
}

export function Board() {
  const v = useApp((s) => s.v)
  const o = S.ooda,
    R = computeOoda()
  const bdRef = useRef<HTMLDivElement>(null)
  const [lay, setLay] = useState<Lay | null>(null)
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null)
  const [dropK, setDropK] = useState(-1)

  // where the browser put the boxes: read after every render, and again when the board's size or the fonts change
  const measure = useCallback(() => {
    const bd = bdRef.current,
      L = bd && readLay(bd)
    if (L) setLay((p) => (p && p.sig === L.sig ? p : L))
  }, [])
  useLayoutEffect(measure)
  useEffect(() => {
    const bd = bdRef.current!
    let raf = 0
    const later = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(measure)
    }
    const ro = new ResizeObserver(later)
    ro.observe(bd)
    document.fonts?.addEventListener('loadingdone', later)
    return () => {
      ro.disconnect()
      cancelAnimationFrame(raf)
      document.fonts?.removeEventListener('loadingdone', later)
    }
  }, [measure])

  const geo = useMemo(() => (lay && R ? boardGeo(R, lay) : null), [lay, R, v]) // v on purpose: redraw when the board changes
  const placed = useMemo<FlowNode[]>(() => {
    if (!lay || !geo) return []
    const out: FlowNode[] = []
    const fixed = { selectable: false, focusable: false, connectable: false, handles: HANDLES }
    o.stages.forEach((ids) =>
      ids.forEach((id) => {
        const r = lay.boxes.get(id)
        if (r)
          out.push({
            id: 'b:' + id,
            type: 'oobox',
            position: { x: r.x, y: r.y },
            width: r.w,
            height: r.h,
            measured: { width: r.w, height: r.h },
            zIndex: 2,
            draggable: true,
            ...fixed,
            data: { id },
          })
      })
    )
    for (const d of geo.dias)
      out.push({
        id: 'd:' + d.d.id,
        type: 'oodia',
        position: { x: d.x - 8, y: d.y - 8 },
        width: 16,
        height: 16,
        measured: { width: 16, height: 16 },
        zIndex: 3,
        draggable: false,
        ...fixed,
        data: d,
      })
    return out
  }, [lay, geo, v]) // v on purpose: redraw when the board changes
  // the box being dragged follows the pointer, over the rest
  const nodes = useMemo(
    () =>
      drag
        ? placed.map((n) =>
            n.id === 'b:' + drag.id ? { ...n, position: { x: drag.x, y: drag.y }, zIndex: 10 } : n
          )
        : placed,
    [placed, drag]
  )
  const edges = useMemo<SegEdgeT[]>(
    () =>
      geo
        ? geo.segs.map((sg) => ({
            id: 's:' + sg.key,
            type: 'ooseg',
            source: sg.src,
            target: sg.tgt,
            zIndex: 0,
            selectable: false,
            focusable: false,
            data: sg,
          }))
        : [],
    [geo]
  )

  const onNodesChange = useCallback((ch: NodeChangeset<FlowNode>) => {
    for (const c of ch)
      if (c.type === 'position' && c.dragging && c.position && c.id.startsWith('b:'))
        setDrag({ id: c.id.slice(2), x: c.position.x, y: c.position.y })
  }, [])
  const stageAt = (ev: MouseEvent | TouchEvent) => {
    const p = pointOf(ev),
      bd = bdRef.current
    if (!p || !bd) return -1
    for (const st of bd.querySelectorAll<HTMLElement>('.oo-st')) {
      const r = st.getBoundingClientRect()
      if (p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom) return +st.dataset.k!
    }
    return -1
  }
  const onNodeDrag = (ev: MouseEvent | TouchEvent, n: FlowNode) => {
    const k = stageAt(ev),
      id = n.id.slice(2)
    setDropK(k >= 0 && k !== ooStageOf(id) ? k : -1)
    tipHide()
  }
  const onNodeDragStop = (ev: MouseEvent | TouchEvent, n: FlowNode) => {
    const k = stageAt(ev),
      id = n.id.slice(2)
    setDrag(null)
    setDropK(-1)
    if (k >= 0 && k !== ooStageOf(id)) act.ooMove(id, k)
  }

  // a big frame (many entities, or a crowded stage) gets compact boxes: the name only, the rest on hover
  const dense = ooCount() > 14 || o.stages.some((a) => a.length > 5),
    tall = !!R && R.dias.size > 8
  const dia = o.dia && R ? R.dias.get(o.dia) : null,
    diaAt = dia && geo ? geo.pos.get(dia.id) : null
  return (
    <div
      className={
        'oo-board' + (dense ? ' dense' : '') + (tall ? ' tall' : '') + (drag ? ' dragging' : '')
      }
      id='oo-board'
      ref={bdRef}
    >
      <Markers />
      {[0, 1, 2, 3].map((k) => (
        <Stage key={k} k={k} R={R} drop={dropK === k} />
      ))}
      <div className='oo-flow'>
        <ReactFlow<FlowNode, SegEdgeT>
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          proOptions={FLOW_PRO}
          onNodesChange={onNodesChange}
          onNodeClick={(_, n) => {
            if (n.type === 'oobox') act.ooBox(n.id.slice(2))
            else act.ooDia(n.id.slice(2))
          }}
          onNodeDrag={onNodeDrag}
          onNodeDragStop={onNodeDragStop}
          nodeDragThreshold={6}
          autoPanOnNodeDrag={false}
          nodeOrigin={[0, 0]}
          defaultViewport={{ x: 0, y: 0, zoom: 1 }}
          minZoom={1}
          maxZoom={1}
          zIndexMode='manual'
          panOnDrag={false}
          panOnScroll={false}
          zoomOnScroll={false}
          zoomOnPinch={false}
          zoomOnDoubleClick={false}
          preventScrolling={false}
          selectionOnDrag={false}
          nodesConnectable={false}
          elementsSelectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          edgesReconnectable={false}
          deleteKeyCode={null}
          selectionKeyCode={null}
          multiSelectionKeyCode={null}
          panActivationKeyCode={null}
          zoomActivationKeyCode={null}
          disableKeyboardA11y
          onlyRenderVisibleElements={false}
          attributionPosition='bottom-right'
        >
          {geo && geo.stubs.length > 0 && (
            <ViewportPortal>
              <svg className='layer' style={{ zIndex: 3 }} aria-hidden='true'>
                {geo.stubs.map((s, i) => (
                  <g key={i}>
                    <path className='oo-nr' d={s.d} />
                    <path className='oo-nr bar' d={s.bar} />
                  </g>
                ))}
              </svg>
            </ViewportPortal>
          )}
        </ReactFlow>
      </div>
      <Tip at='board' cls='oo-tip' gap={12} pad={4} />
      {R && dia && diaAt && lay && <DiaPop R={R} d={dia} at={diaAt} W={lay.W} H={lay.H} />}
    </div>
  )
}
