/* The Structure tab's chart, and the Frame tab's Structure frame, drawn with xyflow: every box on it (an entity, or a person at the People level) an xyflow
   node, under the box of the formation it is in; every reporting line an xyflow edge, from a formation down to what is
   in it, along the path laid out with the boxes (src/app/structure.ts).

   Click a box for its reporting line in the panel: the boxes from the top down to it, and the HQs it reports to, stay
   dark. Its − and + fold and open a formation (or show a unit's people), as the ring's do; a double-click zooms in on
   it. Zoomed out, the boxes are drawn plain and the upper levels are named in letters that keep their size, as the
   ring's names do. Opening or folding keeps the box in place on screen; a new Detail level, Services filter or size
   puts the whole chart back in view.

   As a Structure frame, the chart holds only what is on the frame (with a thicker edge), under the formations above
   it: + on a box shows everything in it, and − hides that again, keeping what is on the frame. */
import { memo, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import {
  Handle,
  Position,
  ReactFlow,
  ViewportPortal,
  useReactFlow,
  useViewportStore,
  type Edge,
  type EdgeProps,
  type EdgeTypes,
  type Node,
  type NodeHandle,
  type NodeProps,
  type NodeTypes,
  type Viewport,
} from '@xyflow/react'
import { act } from '../app/actions'
import { FLOW_PRO } from '../app/consts'
import { reportsTo } from '../app/groups'
import { BOX, MARGIN, ORG, type OrgBox } from '../app/structure'
import { FIG, M, S, useApp } from '../app/state'
import { nm, realRef } from '../app/tree'
import { fitText, plural, textW, typeName } from '../app/util'
import type { PlaceRef } from '../app/types'

/** below this zoom the boxes are drawn plain, and the upper levels named in letters that keep their size */
const FAR = 0.5

/** a box, its classes, whether its − shows (everything in it shown), and whether the chart shows only the picks */
type BoxData = { b: OrgBox; cls: string; open: boolean; only: boolean }
type BoxNodeT = Node<BoxData, 'orgbox'>
type TieData = { d: string; cls: string }
type TieEdgeT = Edge<TieData, 'orgtie'>

/** what the chart lends its boxes: the box whose + or − was pressed (kept in place), the box clicked (already in
 * view), and moving the view to a box */
const orgApi: {
  anchor: string | null
  clicked: string | null
  reveal?: (id: string, zoomIn: boolean) => void
  zoomTo?: (id: string) => void
} = { anchor: null, clicked: null }

/* xyflow draws an edge only between handles: every box has two, hidden. Boxes come measured, so xyflow draws them at
   once */
const HANDLES: NodeHandle[] = [
  { type: 'source', position: Position.Bottom, x: BOX.w / 2, y: BOX.h, width: 1, height: 1 },
  { type: 'target', position: Position.Top, x: BOX.w / 2, y: 0, width: 1, height: 1 },
]
const Hidden = () => (
  <>
    <Handle type='source' position={Position.Bottom} className='hh' isConnectable={false} />
    <Handle type='target' position={Position.Top} className='hh' isConnectable={false} />
  </>
)

type Kind = 'top' | 'grp' | 'hq' | 'unit' | 'person'
export const kindOf = (r: PlaceRef): Kind =>
  r.kind === 'person'
    ? 'person'
    : r.kind === 'rest'
      ? 'unit'
      : r.id === '__root'
        ? 'top'
        : !r.isUnit
          ? 'grp'
          : r.type === 'hq'
            ? 'hq'
            : 'unit'
/** a box's mark, as the ring marks its places: a ring for a formation, a square for an HQ, a dot for a unit or a person */
export const OrgMark = ({ k }: { k: Kind }) => (
  <svg className='obm' width='10' height='10' viewBox='-5 -5 10 10' aria-hidden='true'>
    {k === 'hq' ? (
      <rect x={-3.6} y={-3.6} width={7.2} height={7.2} />
    ) : k === 'grp' || k === 'top' ? (
      <circle r={3.6} className='o' />
    ) : (
      <circle r={k === 'person' ? 2.4 : 3.4} />
    )}
  </svg>
)

/** the name that fits the box: the full name, else the short name, else the full name cut short (by the style) */
function boxName(r: PlaceRef, room: number) {
  const full = nm(r),
    short = r.kind === 'ent' ? r.short : null
  return textW(full, 13, 600) <= room || !short ? full : short
}
/** what a box says under its name */
function boxSub(r: PlaceRef): string {
  if (r.kind === 'person') return r.role || 'Person'
  if (r.kind === 'rest') return plural(r.nPeople, 'person', 'people')
  if (r.id === '__root')
    return `${plural(r.units.length, 'unit')} · ${plural(r.nPeople, 'person', 'people')}`
  return r.isUnit
    ? `${typeName(r)} · ${plural(r.nPeople, 'person', 'people')}`
    : `${typeName(r)} · ${plural(r.units.length, 'unit')}`
}

const BoxNode = memo(function BoxNode({ data }: NodeProps<BoxNodeT>) {
  const { b, cls, open, only } = data,
    r = b.n.ref,
    k = kindOf(r),
    x = realRef(r)
  const ent = r.kind === 'ent' ? r : null
  // the top is always open in the Structure tab; on a Structure frame, its + shows what is in it, to browse down from
  const tog = !!ent && (only || ent !== M.root) && (ent.kids.length > 0 || ent.people.length > 0)
  const name = boxName(r, BOX.w - 9 - 16 - (tog ? 36 : 8)),
    sub = boxSub(r)
  const up = reportsTo(x)
  const tip = [nm(r), sub, up ? 'Reports to ' + up.name : ''].filter(Boolean).join('\n')
  const togLabel = !ent
    ? ''
    : open
      ? only
        ? `Hide the rest of what is in ${ent.name}`
        : `Fold ${ent.name}`
      : ent.isUnit
        ? `Show the ${plural(ent.people.length, 'person', 'people')} in ${ent.name}`
        : `${only ? 'Show everything in' : 'Open'} ${ent.name}: ${plural(ent.kids.length, 'entity', 'entities')} in it`
  return (
    <>
      <div className={'obx ' + k + cls} data-id={b.id}>
        <button
          type='button'
          className='obb'
          data-act='org-sel'
          data-id={x.id}
          aria-pressed={cls.includes(' sel')}
          title={tip}
          onClick={() => {
            orgApi.clicked = b.id
            act.orgSel(x.id)
          }}
          onDoubleClick={() => orgApi.zoomTo?.(b.id)}
          onFocus={(ev) => {
            if (ev.currentTarget.matches(':focus-visible')) orgApi.reveal?.(b.id, false)
          }}
        >
          <span className='obn'>
            <OrgMark k={k} />
            <b>{name}</b>
          </span>
          <span className='obs'>{sub}</span>
        </button>
        {tog && ent && (
          <button
            type='button'
            className='obt'
            data-act={(only ? 'org-' : '') + (open ? 'fold' : 'open')}
            data-id={ent.id}
            aria-label={togLabel}
            title={togLabel}
            onClick={() => {
              orgApi.anchor = b.id
              if (only) (open ? act.orgFold : act.orgOpen)(ent.id)
              else if (open) act.fold(ent.id)
              else act.open(ent.id)
            }}
          >
            {open ? '−' : '+'}
          </button>
        )}
      </div>
      <Hidden />
    </>
  )
})

/** a reporting line, from a formation down to what is in it */
const TieEdge = memo(function TieEdge({ source, target, data }: EdgeProps<TieEdgeT>) {
  return <path className={'tie' + data!.cls} d={data!.d} data-s={source} data-t={target} />
})

const nodeTypes: NodeTypes = { orgbox: BoxNode }
const edgeTypes: EdgeTypes = { orgtie: TieEdge }

/* the nodes and edges, kept from one draw to the next while they stay the same, so only the boxes that change are
   drawn again (a selection changes a few, not all of them) */
let keptN = new Map<string, BoxNodeT>(),
  keptE = new Map<string, TieEdgeT>()
function boxNodes(): BoxNodeT[] {
  const next = new Map<string, BoxNodeT>()
  const out = ORG.boxes.map((b) => {
    const cls =
      (ORG.held === b.id ? ' sel' : ORG.on.has(b.id) ? ' on' : '') +
      (ORG.rep.has(b.id) ? ' rep' : '') +
      (ORG.picks.has(b.id) ? ' pk' : '')
    // its − or +: on the Structure frame, whether everything in it is shown; else whether it is open
    const only = ORG.only,
      open = only ? S.org.open.has(b.id) : !!b.n.kids
    const o = keptN.get(b.id),
      ob = o && o.data.b
    const n: BoxNodeT =
      o &&
      ob &&
      o.data.cls === cls &&
      ob.x === b.x &&
      ob.y === b.y &&
      ob.n.ref === b.n.ref &&
      o.data.open === open &&
      o.data.only === only
        ? o
        : {
            id: b.id,
            type: 'orgbox',
            position: { x: b.x, y: b.y },
            width: BOX.w,
            height: BOX.h,
            measured: { width: BOX.w, height: BOX.h },
            zIndex: 2,
            handles: HANDLES,
            draggable: false,
            selectable: false,
            focusable: false,
            connectable: false,
            data: { b, cls, open, only },
          }
    next.set(b.id, n)
    return n
  })
  keptN = next
  return out
}
function tieEdges(): TieEdgeT[] {
  const next = new Map<string, TieEdgeT>()
  const out = ORG.ties.map((t) => {
    const lit = ORG.on.has(t.t) || ORG.rep.has(t.t),
      cls = lit ? ' on' : ''
    const o = keptE.get(t.id)
    const e: TieEdgeT =
      o && o.data!.d === t.d && o.data!.cls === cls
        ? o
        : {
            id: t.id,
            type: 'orgtie',
            source: t.s,
            target: t.t,
            zIndex: lit ? 1 : 0,
            selectable: false,
            focusable: false,
            data: { d: t.d, cls },
          }
    next.set(t.id, e)
    return e
  })
  keptE = next
  return out
}

/** how large the whole chart shows in the fig */
const fitZoom = () =>
  ORG.w && ORG.h
    ? Math.min(1, (FIG.W - 2 * MARGIN.x) / ORG.w, (FIG.H - MARGIN.top - MARGIN.bottom) / ORG.h)
    : 1
const minZoom = () => Math.max(0.02, Math.min(0.25, fitZoom() * 0.8))
/** the whole chart in view, in the middle, below the key (its top there, when it is taller than the room) */
function homeView(): Viewport {
  if (!ORG.boxes.length) return { x: 0, y: 0, zoom: 1 }
  const z = Math.max(fitZoom(), minZoom())
  const free = FIG.H - MARGIN.top - MARGIN.bottom - ORG.h * z
  return { x: (FIG.W - ORG.w * z) / 2, y: MARGIN.top + Math.max(0, free / 2), zoom: z }
}

/* ---------- zoomed out: the upper levels named in letters that keep their size ---------- */
interface FarLabel {
  id: string
  x: number
  y: number
  t: string
  on: boolean
}
function farLabels(k: number): FarLabel[] {
  const px = 12,
    taken: number[][] = [],
    out: FarLabel[] = []
  // level by level from the top down, the top itself last: the header names it already
  const cands = ORG.boxes
    .filter((b) => b.depth <= ORG.cut)
    .sort((a, b) => (a.depth || Infinity) - (b.depth || Infinity))
  for (const b of cands) {
    const r = b.n.ref,
      room = Math.max(BOX.w, b.w) * k
    if (room < 44) continue
    const full = nm(r),
      short = r.kind === 'ent' ? r.short : null
    const t =
      textW(full, px, 600) <= room
        ? full
        : short && textW(short, px, 600) <= room
          ? short
          : fitText(short || full, room, px, 600)
    // a name cut down to a stub says nothing: leave it for a closer zoom
    if (!t || (t.endsWith('…') && t.length < 9)) continue
    const w = (textW(t, px, 600) + 6) / k,
      h = (px + 6) / k,
      cx = b.x + BOX.w / 2,
      cy = b.y + BOX.h / 2
    const rect = [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2]
    if (taken.some((q) => rect[0] < q[2] && q[0] < rect[2] && rect[1] < q[3] && q[1] < rect[3]))
      continue
    taken.push(rect)
    out.push({ id: b.id, x: cx, y: cy, t, on: ORG.held === b.id || ORG.on.has(b.id) })
  }
  return out
}
function FarLabels() {
  useApp((s) => s.v)
  const k = useViewportStore((s) => s.transform[2]),
    kd = useDeferredValue(k),
    far = kd < FAR
  const sv = ORG.sv
  const L = useMemo(() => (far ? farLabels(kd) : []), [far, kd, sv])
  if (!L.length) return null
  return (
    <svg className='layer olabels' style={{ zIndex: 5 }} aria-hidden='true'>
      {L.map((l) => (
        <text
          key={l.id}
          x={l.x.toFixed(1)}
          y={l.y.toFixed(1)}
          dy='0.35em'
          textAnchor='middle'
          className={l.on ? 'on' : undefined}
          style={{ fontSize: (12 / kd).toFixed(2) + 'px', strokeWidth: (3 / kd).toFixed(2) + 'px' }}
        >
          {l.t}
        </text>
      ))}
    </svg>
  )
}

/** what the chart's marks mean */
function OrgKey() {
  return (
    <div className='okey' id='okey'>
      <span>
        <OrgMark k='grp' />
        Formation
      </span>
      <span>
        <OrgMark k='hq' />
        HQ
      </span>
      <span>
        <OrgMark k='unit' />
        Unit
      </span>
      {S.base === 'person' && (
        <span>
          <OrgMark k='person' />
          Person
        </span>
      )}
    </div>
  )
}

export function StructureFlow() {
  useApp((s) => s.v)
  const sv = ORG.sv
  const nodes = useMemo(boxNodes, [sv])
  const edges = useMemo(tieEdges, [sv])
  const rf = useReactFlow<BoxNodeT, TieEdgeT>()
  const far = useViewportStore((s) => s.transform[2] < FAR)
  const start = useMemo(homeView, [])
  const prev = useRef<{ key: string; pos: Map<string, [number, number]> } | null>(null)
  const seen = useRef<string | null>(null)

  useEffect(() => {
    orgApi.reveal = (id, zoomIn) => {
      const b = ORG.boxes.find((x) => x.id === id)
      if (!b) return
      const v = rf.getViewport(),
        k = v.zoom
      const sx = b.x * k + v.x,
        sy = b.y * k + v.y
      const inView =
        sx >= 8 && sy >= 8 && sx + BOX.w * k <= FIG.W - 8 && sy + BOX.h * k <= FIG.H - 8
      if (inView && !(zoomIn && k < FAR)) return
      void rf.setCenter(b.x + BOX.w / 2, b.y + BOX.h / 2, {
        zoom: zoomIn ? Math.max(k, 0.85) : k,
        duration: 300,
      })
    }
    orgApi.zoomTo = (id) => {
      const b = ORG.boxes.find((x) => x.id === id)
      if (b)
        void rf.setCenter(b.x + BOX.w / 2, b.y + BOX.h / 2, {
          zoom: Math.max(rf.getZoom(), 1),
          duration: 300,
        })
    }
    return () => {
      orgApi.reveal = undefined
      orgApi.zoomTo = undefined
    }
  }, [rf])

  // a new layout: the whole chart back in view when the level, the filter or the size changed; else the box that was
  // opened or folded (or the selection) kept where it was on screen
  useLayoutEffect(() => {
    const p = prev.current,
      pos = new Map(ORG.boxes.map((b) => [b.id, [b.x, b.y] as [number, number]]))
    prev.current = { key: ORG.key, pos }
    const a = orgApi.anchor ?? ORG.held
    orgApi.anchor = null
    if (!p) return // the first draw starts at homeView()
    if (p.key !== ORG.key) {
      void rf.setViewport(homeView())
      return
    }
    const o = a ? p.pos.get(a) : undefined,
      n = a ? pos.get(a) : undefined
    if (o && n && (o[0] !== n[0] || o[1] !== n[1])) {
      const v = rf.getViewport()
      void rf.setViewport({
        x: v.x - (n[0] - o[0]) * v.zoom,
        y: v.y - (n[1] - o[1]) * v.zoom,
        zoom: v.zoom,
      })
    }
  }, [sv, rf])

  // the selection, picked in the panel or found by the search: brought into view, near enough to read
  useEffect(() => {
    const h = ORG.held
    if (h === seen.current) return
    seen.current = h
    const clicked = orgApi.clicked === h
    orgApi.clicked = null
    if (h && !clicked) orgApi.reveal?.(h, true)
  }, [sv])

  const zoom = (f: number) => {
    void rf.zoomTo(Math.max(minZoom(), Math.min(2, rf.getZoom() * f)), { duration: 200 })
  }
  const big = ORG.boxes.length > 1500
  return (
    <>
      <div
        className={
          'orgc' + (far ? ' far' : '') + (ORG.held ? ' picked' : '') + (ORG.only ? ' only' : '')
        }
        id='orgc'
        role='group'
        aria-label={
          ORG.only
            ? `A Structure frame of ${M.name}: what is on the frame, under the formations above it. Pick a box for its reporting line in the panel.`
            : `The reporting structure of ${M.name}: each entity under the formation it is in. Pick one for its reporting line in the panel.`
        }
      >
        <ReactFlow<BoxNodeT, TieEdgeT>
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          proOptions={FLOW_PRO}
          nodeOrigin={[0, 0]}
          defaultViewport={start}
          minZoom={minZoom()}
          maxZoom={2}
          zIndexMode='manual'
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          edgesReconnectable={false}
          deleteKeyCode={null}
          selectionKeyCode={null}
          multiSelectionKeyCode={null}
          zoomOnDoubleClick={false}
          disableKeyboardA11y
          onlyRenderVisibleElements={big}
          attributionPosition='top-right'
        >
          <ViewportPortal>
            <FarLabels />
          </ViewportPortal>
        </ReactFlow>
      </div>
      <OrgKey />
      <div className='znote' id='oznote'>
        {far && ORG.boxes.length ? 'Zoomed out: zoom in for every name, or double-click a box' : ''}
      </div>
      <div className='zoom' role='group' aria-label='Zoom'>
        <button type='button' id='ozin' aria-label='Zoom in' onClick={() => zoom(1.4)}>
          +
        </button>
        <button type='button' id='ozout' aria-label='Zoom out' onClick={() => zoom(1 / 1.4)}>
          −
        </button>
        <button
          type='button'
          id='ozfit'
          aria-label='Fit the whole chart'
          onClick={() => {
            void rf.setViewport(homeView(), { duration: 250 })
          }}
        >
          Fit
        </button>
      </div>
    </>
  )
}
