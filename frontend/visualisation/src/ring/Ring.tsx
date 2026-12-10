/* The ring, drawn with xyflow. Every place on the ring (a formation, a unit, a person, the rest of a unit) is an xyflow
   node, and the traffic between two places on one channel an xyflow edge, bundled through the middle along the tree.
   The rest is drawn in layers inside xyflow's viewport (ViewportPortal), so it pans and zooms with the ring:

     z -2  the reporting lines' arcs and their names (click one to fold it)
     z -1  the channel tracks round the ring
     z  0  the traffic (edges; z 1 when lit)
     z  2  the links of what the pointer is on
     z  3  the lens' overlay: routes, gaps, the frame's routes
     z  4  the stops' letters and the frame's marks
     z  5  the names round the ring
     z  6  the places (nodes), each with its wedge to point at
     z  7  the balls running along the routes

   Flow coordinates are the fig's pixels at zoom 1, with the ring's centre at (cx, cy); the geometry from layout() is
   centred on 0, so every layer sits in translate(cx, cy). Pointing at a place or a link changes only the hover store:
   the edges are not drawn again, a style rule dims them and the hover layer draws the lit ones on top. */
import { memo, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import {
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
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
} from '@xyflow/react'
import { create } from 'zustand'
import { bandClick, dom, leafClick, leafDbl } from '../app/actions'
import { FLOW_PRO } from '../app/consts'
import { tracksOn } from '../app/layout'
import { SCENE, arcD, computeLabels, computeScene, type Scene } from '../app/scene'
import { FIG, G, M, S, VE, bump, ringApi, useApp, useHover } from '../app/state'
import { bandTip, edgeTip, leafTip, tipHide, tipMove, tipShow } from '../app/tips'
import { orgOn } from '../app/structure'
import { pt } from '../app/util'
import type { HNode, VEdge } from '../app/types'
import { vnode } from './vsvg'
import { Tokens } from './Tokens'
import { Legend } from './Legend'
import { Details } from '../panels/Explore'
import { Pop } from './Pop'
import { Tip } from '../ui/Tip'
import { StructureFlow } from '../structure/Chart'

type PlaceData = {
  n: HNode
  deg: number
  off: boolean
  wedge: string
  ox: number
  oy: number
  rp: number
}
type PlaceNodeT = Node<PlaceData, 'place'>
type LinkData = { e: VEdge; cls: string; w: number; cx: number; cy: number; hit: boolean }
type LinkEdgeT = Edge<LinkData, 'link'>

/* xyflow draws an edge only between handles, and when it measures a node it reads them from the DOM: every place has
   one of each kind, hidden, at its centre. A place comes with its size already measured (12 by 12), so xyflow keeps it
   drawn when the scene makes it afresh */
const HANDLES: NodeHandle[] = [
  { type: 'source', position: Position.Top, x: 6, y: 6, width: 1, height: 1 },
  { type: 'target', position: Position.Top, x: 6, y: 6, width: 1, height: 1 },
]
const Hidden = () => (
  <>
    <Handle type='source' position={Position.Top} className='hh' isConnectable={false} />
    <Handle type='target' position={Position.Top} className='hh' isConnectable={false} />
  </>
)

/** a place: its mark (a dot for a person, a square for an HQ, a ring for a folded group or the rest of a unit) and the
 * wedge of the ring in front of it, from the links to past its name, that the pointer finds it by */
const PlaceNode = memo(function PlaceNode({ data }: NodeProps<PlaceNodeT>) {
  const { n, deg, off, wedge, ox, oy, rp } = data,
    ref = n.data.ref
  const mark =
    ref.kind === 'person' ? (
      <circle r={rp} />
    ) : ref.kind === 'rest' ? (
      <circle r={3.4} className='rest' />
    ) : !ref.isUnit ? (
      <circle r={5} className='grp' />
    ) : ref.type === 'hq' ? (
      <rect x={-3.6} y={-3.6} width={7.2} height={7.2} />
    ) : (
      <circle r={3 + Math.min(2.4, Math.sqrt(ref.nPeople) / 3)} />
    )
  return (
    <>
      <svg className='pl' width={12} height={12} aria-hidden='true'>
        <g transform='translate(6,6)'>
          <g
            className={'nd' + (off ? ' off' : '')}
            data-id={n.data.id}
            transform={`rotate(${deg.toFixed(1)})`}
          >
            {mark}
          </g>
          <path
            className='wedge'
            d={wedge}
            transform={`translate(${ox.toFixed(1)},${oy.toFixed(1)})`}
            onPointerEnter={(ev) => {
              useHover.setState({ leaf: n.data.id, edge: null })
              tipShow(ev, leafTip(n))
            }}
            onPointerMove={tipMove}
            onPointerLeave={() => {
              useHover.setState({ leaf: null })
              tipHide()
            }}
            onClick={(ev) => leafClick(ev, n)}
            onDoubleClick={() => leafDbl(n)}
          />
        </g>
      </svg>
      <Hidden />
    </>
  )
})

/** the traffic between two places on one channel, in its colour: thicker for more messages */
const LinkEdge = memo(function LinkEdge({ data }: EdgeProps<LinkEdgeT>) {
  const { e, cls, w, cx, cy, hit } = data!
  return (
    <g transform={`translate(${cx},${cy})`}>
      <path className={cls} d={e.d} strokeWidth={w} />
      {hit && (
        <path
          className='eh'
          d={e.d}
          onPointerEnter={(ev) => {
            useHover.setState({ edge: e, leaf: null })
            tipShow(ev, edgeTip(e))
          }}
          onPointerMove={tipMove}
          onPointerLeave={() => {
            useHover.setState({ edge: null })
            tipHide()
          }}
        />
      )}
    </g>
  )
})

const nodeTypes: NodeTypes = { place: PlaceNode }
const edgeTypes: EdgeTypes = { link: LinkEdge }

function placeNodes(sc: Scene): PlaceNodeT[] {
  if (!sc.ready || !G) return []
  const Gm = G,
    near = sc.near,
    rp = Math.max(0.9, Math.min(2.4, Gm.step * Gm.r0 * 0.3))
  const w0 = Gm.r0 - 12,
    w1 = Gm.rLabel + Math.max(Gm.labelSpace, 18)
  return Gm.leaves.map((n) => {
    const [x, y] = pt(Gm.r0, n.x)
    return {
      id: n.data.id,
      type: 'place',
      position: { x: sc.cx + x, y: sc.cy + y },
      width: 12,
      height: 12,
      measured: { width: 12, height: 12 },
      zIndex: 6,
      handles: HANDLES,
      draggable: false,
      selectable: false,
      focusable: false,
      connectable: false,
      data: {
        n,
        deg: (n.x * 180) / Math.PI,
        off: !!near && !near.has(n.data.id),
        wedge: arcD(w0, w1, n.x - Gm.step / 2, n.x + Gm.step / 2),
        ox: -x,
        oy: -y,
        rp,
      },
    }
  })
}
function linkEdges(sc: Scene): LinkEdgeT[] {
  if (!sc.ready) return []
  const hit = VE.length <= 5000
  return VE.map((e) => {
    const cls = sc.edgeCls.get(e.k) || 'e'
    return {
      id: e.k,
      type: 'link',
      source: e.s.id,
      target: e.t.id,
      zIndex: cls.includes(' lit') ? 1 : 0,
      selectable: false,
      focusable: false,
      data: { e, cls, w: sc.edgeW.get(e.k) || 1, cx: sc.cx, cy: sc.cy, hit },
    }
  })
}

/* ---------- the layers ---------- */
const Layer = ({
  z,
  children,
  className = '',
}: {
  z: number
  children?: React.ReactNode
  className?: string
}) => (
  <svg className={'layer ' + className} style={{ zIndex: z }} aria-hidden='true'>
    {children}
  </svg>
)
function Bands({ sc }: { sc: Scene }) {
  return (
    <Layer z={-2} className='bands'>
      <defs>
        {sc.bands.map(
          (b) => b.label && <path key={b.label.pid} id={'r' + b.label.pid} d={b.label.pd} />
        )}
      </defs>
      <g transform={`translate(${sc.cx},${sc.cy})`}>
        {sc.bands.map((b) => (
          <g
            key={b.id}
            className='bd'
            onPointerEnter={(ev) => tipShow(ev, bandTip(b.n))}
            onPointerMove={tipMove}
            onPointerLeave={tipHide}
            onClick={() => bandClick(b.n)}
          >
            <path className={b.cls} d={b.d} />
            {b.label && (
              <text
                className={'blb' + (b.label.d1 ? ' d1' : '')}
                dy='0.35em'
                style={{ fontSize: b.label.px + 'px' }}
              >
                <textPath href={'#r' + b.label.pid} startOffset='50%' textAnchor='middle'>
                  {b.label.text}
                </textPath>
              </text>
            )}
          </g>
        ))}
      </g>
    </Layer>
  )
}
const Cells = memo(
  function Cells({ sc }: { sc: Scene }) {
    return (
      <Layer z={-1}>
        <g transform={`translate(${sc.cx},${sc.cy})`}>
          {sc.cells.map((c, i) => (
            <path key={i} className={c.c} d={c.d} />
          ))}
        </g>
      </Layer>
    )
  },
  (a, b) => a.sc.sv === b.sc.sv && a.sc.cells === b.sc.cells
)

/** the links of what the pointer is on, lit, over the rest */
function HoverLinks({ sc }: { sc: Scene }) {
  const leaf = useHover((s) => s.leaf),
    edge = useHover((s) => s.edge)
  const hot = useMemo(
    () => (edge ? [edge] : leaf ? VE.filter((e) => e.s.id === leaf || e.t.id === leaf) : []),
    [leaf, edge]
  )
  if (!hot.length) return null
  return (
    <Layer z={2}>
      <g transform={`translate(${sc.cx},${sc.cy})`}>
        {hot.map((e) => (
          <path
            key={e.k}
            className={'e m' + e.m + ' lit hot'}
            d={e.d}
            strokeWidth={sc.edgeW.get(e.k) || 1}
          />
        ))}
      </g>
    </Layer>
  )
}
/* what the pointer is on, and the places it talks to, keep their names dark; the rest grey. A style rule per place,
   so pointing never draws the ring again */
function HoverStyle() {
  const leaf = useHover((s) => s.leaf),
    edge = useHover((s) => s.edge)
  const css = useMemo(() => {
    let near: Set<string> | null = null
    if (edge) near = new Set([edge.s.id, edge.t.id])
    else if (leaf) {
      near = new Set([leaf])
      for (const e of VE) {
        if (e.s.id === leaf) near.add(e.t.id)
        if (e.t.id === leaf) near.add(e.s.id)
      }
    }
    if (!near) return ''
    const ids = [...near].map((id) => `"${CSS.escape(id)}"`)
    return (
      `.ring.hov .nd{opacity:.35}.ring.hov .lb{fill:var(--ink3);font-weight:400}` +
      `${ids.map((id) => `.ring.hov .nd[data-id=${id}]`).join(',')}{opacity:1}` +
      `${ids.map((id) => `.ring.hov .lb[data-id=${id}]`).join(',')}{fill:var(--ink);font-weight:600}`
    )
  }, [leaf, edge])
  return css ? <style>{css}</style> : null
}

/** the zoom note: how many names are shown, or why there is nothing to draw */
const useZnote = create<{ note: string }>(() => ({ note: '' }))
/* the names round the ring: they keep their size on screen, so zooming in makes room for more of them */
function Labels({ sc }: { sc: Scene }) {
  const k = useViewportStore((s) => s.transform[2]),
    kd = useDeferredValue(k)
  const L = useMemo(() => computeLabels(kd), [sc, sc.sv, kd]) // sc.sv on purpose: the ring changes with it
  useEffect(() => {
    useZnote.setState({ note: L.note })
  }, [L.note])
  const sw = (3 / L.k).toFixed(2) + 'px',
    lw = (1 / L.k).toFixed(2)
  return (
    <Layer z={5}>
      <g transform={`translate(${sc.cx},${sc.cy})`}>
        {L.leads.map((l) => (
          <line
            key={l.id}
            className='llead'
            x1={l.x1.toFixed(1)}
            y1={l.y1.toFixed(1)}
            x2={l.x2.toFixed(1)}
            y2={l.y2.toFixed(1)}
            style={{ strokeWidth: lw }}
          />
        ))}
        {L.labels.map((l) => (
          <text
            key={l.id}
            className={l.cls}
            data-id={l.id}
            transform={l.tr}
            textAnchor={l.anchor}
            dy='0.35em'
            style={{ fontSize: L.LF.toFixed(2) + 'px', strokeWidth: sw }}
          >
            {l.parts.length === 1
              ? l.parts[0].t
              : l.parts.map((p, i) => (
                  <tspan key={i} className={p.tri ? 'ltri' : undefined}>
                    {p.t}
                  </tspan>
                ))}
          </text>
        ))}
      </g>
    </Layer>
  )
}

function RingFlow() {
  useApp((s) => s.v)
  const sc = SCENE
  const nodes = useMemo(() => placeNodes(sc), [sc, sc.sv]) // sc.sv on purpose: the ring changes with it
  const edges = useMemo(() => linkEdges(sc), [sc, sc.sv]) // sc.sv on purpose: the ring changes with it
  const { setViewport, zoomTo, getZoom } = useReactFlow()
  const wrap = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ringApi.reset = (animate) => {
      void setViewport({ x: 0, y: 0, zoom: 1 }, animate ? { duration: 200 } : undefined)
    }
    return () => {
      ringApi.reset = undefined
    }
  }, [setViewport])
  // pointing at something dims the rest of the traffic (a class on the wrapper, set without drawing the ring again)
  useEffect(
    () =>
      useHover.subscribe((s) => {
        const el = wrap.current
        if (!el) return
        el.classList.toggle('hovering', !!(s.leaf || s.edge))
        el.classList.toggle('hov', !!(s.leaf || s.edge))
      }),
    []
  )
  const cls = 'ring' + (S.lens === 'trace' ? ' picking' : '') + (sc.dense ? ' dense' : '')
  const zoom = (f: number) => {
    void zoomTo(Math.max(0.5, Math.min(8, getZoom() * f)), { duration: 200 })
  }
  return (
    <>
      <div
        className={cls}
        ref={wrap}
        id='ring'
        role='img'
        aria-label={
          'Radial chart: the organisation as a ring, communication links bundled through the centre' +
          (tracksOn() ? ', and the channels each unit is set up for as tracks around the ring' : '')
        }
      >
        <ReactFlow<PlaceNodeT, LinkEdgeT>
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          proOptions={FLOW_PRO}
          nodeOrigin={[0.5, 0.5]}
          defaultViewport={{ x: 0, y: 0, zoom: 1 }}
          minZoom={0.5}
          maxZoom={8}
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
          onlyRenderVisibleElements={false}
          attributionPosition='top-right'
        >
          {sc.ready && (
            <ViewportPortal>
              <Bands sc={sc} />
              <Cells sc={sc} />
              <HoverLinks sc={sc} />
              <Layer z={3} className='focus'>
                <g transform={`translate(${sc.cx},${sc.cy})`}>{vnode(sc.overlay.focus)}</g>
              </Layer>
              <Layer z={4}>
                <g transform={`translate(${sc.cx},${sc.cy})`}>{vnode(sc.overlay.badges)}</g>
              </Layer>
              <Labels sc={sc} />
              <Tokens balls={sc.overlay.balls} cx={sc.cx} cy={sc.cy} />
            </ViewportPortal>
          )}
        </ReactFlow>
      </div>
      <HoverStyle />
      <ZNote ready={sc.ready} empty={sc.empty} />
      <div className='zoom' role='group' aria-label='Zoom'>
        <button type='button' id='zin' aria-label='Zoom in' onClick={() => zoom(1.4)}>
          +
        </button>
        <button type='button' id='zout' aria-label='Zoom out' onClick={() => zoom(1 / 1.4)}>
          −
        </button>
        <button
          type='button'
          id='zre'
          aria-label='Reset zoom'
          onClick={() => ringApi.reset?.(true)}
        >
          Reset
        </button>
      </div>
    </>
  )
}
function ZNote({ ready, empty }: { ready: boolean; empty: string }) {
  const note = useZnote((s) => s.note),
    text = ready ? note : empty
  return (
    <div className='znote' id='znote'>
      {text}
    </div>
  )
}

/** the ring's box (in the Structure tab and for the Frame tab's Structure frame, the chart's): it measures itself, and
 * the ring is worked out again whenever its size changes. In Explore it also holds the card of what is picked */
export function Fig({ legendOver, cardOver }: { legendOver: boolean; cardOver: boolean }) {
  const org = orgOn()
  const figRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = figRef.current!
    dom.fig = el
    const measure = () => {
      const w = el.clientWidth,
        h = el.clientHeight
      if (w === FIG.W && h === FIG.H) return false
      FIG.W = w
      FIG.H = h
      return true
    }
    measure()
    let raf = 0
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        if (measure() && M) {
          computeScene()
          bump()
        }
      })
    })
    ro.observe(el)
    return () => {
      ro.disconnect()
      cancelAnimationFrame(raf)
      dom.fig = null
    }
  }, [])
  return (
    <div className='fig' id='fig' ref={figRef}>
      <ReactFlowProvider key={org ? 'structure' : 'ring'}>
        {org ? <StructureFlow /> : <RingFlow />}
      </ReactFlowProvider>
      {legendOver && !org && <Legend over />}
      {cardOver && <Details over />}
      <Tip at='fig' />
      <Pop />
    </div>
  )
}
