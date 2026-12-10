/* The page's state, kept as OA-4 kept it: the data and models (RAW, FULL, SCOPED and M, the one the lens works on), the
   analysis (A), the ring's tree, geometry and links (T, G, VE, HN, FOCUS), the DADR frame's routes (OO_RES) and the
   UI state (S). They are ES module bindings, read everywhere and set only through the setters here.

   React draws from them: refresh() works out what changed and bumps the app store's version, and every component
   that reads the state re-renders. Hovering and tooltips have stores of their own, so pointing at the ring never
   re-renders the panels. */
import { create } from 'zustand'
import type { Person, RawData } from '../core/types'
import type {
  Analysis,
  DataInfo,
  Focus,
  Geometry,
  GroupInfo,
  HNode,
  Level,
  OodaState,
  OoRes,
  OrgFrame,
  PageModel,
  TraceState,
  Tree,
  UIState,
  VEdge,
} from './types'
import { SERVICES, type Noun } from './levels'

export let RAW: RawData | null = null
/** the whole organisation, and the one for the services chosen in the filter (FULL when all are on) */
export let FULL: PageModel | null = null
export let SCOPED: PageModel | null = null
export let GROUPS: GroupInfo[] = []
export let GSET = new Set<string>()
export let DATA: DataInfo = { from: '', warnings: [] }
/** the model the lens works on, and its analysis. Null until the data has arrived: nothing reads them before */
export let M: PageModel = null as unknown as PageModel
export let A: Analysis = null as unknown as Analysis
export let LEVELS: Level[] = []
/** what the top-level groups are called in a sentence ("service", "services"), after their type in the data */
export let GN: Noun = SERVICES
export let isSample = false
/** the ring: its tree, geometry, links and laid-out nodes, and what the lens lights */
export let T: Tree = null as unknown as Tree
export let G: Geometry | null = null
export let VE: VEdge[] = []
export let HN = new Map<string, HNode>()
export let FOCUS: Focus = { leaves: new Set(), named: new Set(), active: false }
/** the DADR frame's routes, and the signature they were worked out for */
export let OO_RES: OoRes | null = null
export let OO_SIG = ''

export const setRaw = (r: RawData | null) => {
  RAW = r
}
export const setFull = (m: PageModel | null) => {
  FULL = m
}
export const setScoped = (m: PageModel | null) => {
  SCOPED = m
}
export const setGroups = (g: GroupInfo[]) => {
  GROUPS = g
  GSET = new Set(g.map((x) => x.id))
}
export const setData = (d: DataInfo) => {
  DATA = d
}
export const setM = (m: PageModel | null) => {
  M = m as PageModel
}
export const setA = (a: Analysis | null) => {
  A = a as Analysis
}
export const setLevels = (l: Level[]) => {
  LEVELS = l
}
export const setGN = (n: Noun) => {
  GN = n
}
export const setSample = (b: boolean) => {
  isSample = b
}
export const setT = (t: Tree) => {
  T = t
}
export const setG = (g: Geometry | null) => {
  G = g
}
export const setVE = (v: VEdge[]) => {
  VE = v
}
export const setHN = (h: Map<string, HNode>) => {
  HN = h
}
export const setFocus = (f: Focus) => {
  FOCUS = f
}
export const setOoRes = (r: OoRes | null, sig?: string) => {
  OO_RES = r
  if (sig != null) OO_SIG = sig
}

export function newTraceState(): TraceState {
  return {
    routes: [],
    active: null,
    avoid: new Set(),
    out: new Set(),
    ban: new Set(),
    force: null,
    sanctioned: false,
    pick: null,
    edit: null,
    nextId: 1,
  }
}
export const ooEmpty = (): OodaState => ({
  title: 'Untitled frame',
  stages: [[], [], [], []],
  loop: false,
  avoid: new Set(),
  out: new Set(),
  sel: null,
  dia: null,
  text: false,
  tab: 'findings',
})

/** an empty Structure frame (v: the count of changes it carries on from) */
export const orgEmpty = (v = 0): OrgFrame => ({
  title: 'Untitled frame',
  only: new Set(),
  open: new Set(),
  v,
  text: false,
})

export const S: UIState = {
  lens: 'ooda',
  base: 'unit',
  baseAuto: true,
  open: new Set(),
  closed: new Set(),
  autoOpen: new Set(),
  focusPeople: new Set<Person>(),
  sel: null,
  lit: new Set(),
  trace: newTraceState(),
  gaps: { cat: 'shadow', sel: null, filter: null, more: false },
  ooda: ooEmpty(),
  groups: new Set(),
  max: null,
  fkind: 'dadr',
  org: orgEmpty(),
}

/* ---------- what React listens to ---------- */
/** the app's version: bumped by refresh() whenever the state changed */
export const useApp = create<{ v: number; status: 'loading' | 'ready' | 'error' }>(() => ({
  v: 0,
  status: 'loading',
}))
export const bump = () => useApp.setState((s) => ({ v: s.v + 1 }))

/** what the pointer is on: a place on the ring, or a link */
export const useHover = create<{ leaf: string | null; edge: VEdge | null }>(() => ({
  leaf: null,
  edge: null,
}))

/** the tooltip: lines of text (never markup), and where the pointer is */
export interface TipLine {
  tag: 'strong' | 'div'
  cls?: string
  text: string
}
export const useTip = create<{
  lines: TipLine[] | null
  x: number
  y: number
  at: 'fig' | 'board'
}>(() => ({ lines: null, x: 0, y: 0, at: 'fig' }))

/** Trace's popup for picking a stop inside a unit */
export interface PopState {
  w: number
  ent: import('../core/types').Entity
  x: number
  y: number
}
export const usePop = create<{ pop: PopState | null }>(() => ({ pop: null }))

/* the ring's box (the fig) and the legend's, which the ring keeps clear of */
export const FIG = { W: 0, H: 0, left: 0, top: 0 }
export let LEGEND_BOX: { over: boolean; right: number; bottom: number } | null = null
export const setLegendBox = (b: typeof LEGEND_BOX) => {
  LEGEND_BOX = b
}

/** what the ring component lends the rest of the page: resetting its zoom (animated or not) */
export const ringApi: { reset?: (animate: boolean) => void } = {}
