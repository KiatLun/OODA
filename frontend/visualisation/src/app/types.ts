/* The page's own types: the model as the page keeps it, what the analysis finds, the ring's tree and geometry, and the
   state of each lens. */
import type { HierarchyPointNode } from 'd3-hierarchy'
import type { Entity, Link, Model, Person, Ref } from '../core/types'
import type {
  Frame,
  FrameRoute,
  Finding,
  NoRoute,
  PersonCut,
  Stress,
  Threads,
  Verdict,
} from '../core/engine'

/** a detail level: one per level of the organisation with formations to fold */
export interface Level {
  k: number
  name: string
  hint: string
}

/** the model a lens works on, with what the page keeps on it */
export interface PageModel extends Model {
  /** the services (top-level groups) in it, and the depth they sit at */
  groups: Entity[]
  goff: number
  prep?: { levels: Level[]; A: Analysis }
}

/** the place for the people of a unit not shown one by one ("N others") */
export interface RestRef {
  kind: 'rest'
  /** on the frame on its own: the unit is a place, and these are its other people */
  frame?: boolean
  id: string
  name: string
  short?: string | null
  unit: Entity
  parent: Entity
  people: Person[]
  avail: Set<number>
  nPeople: number
}
export type PlaceRef = Ref | RestRef

/** a node of the ring's tree: an entity, a person, or the rest of a unit */
export interface TNode {
  id: string
  ref: PlaceRef
  kids?: TNode[]
  internal?: number
}
export interface Tree {
  root: TNode
  vis: Map<string, TNode>
  rest: Map<string, TNode>
}
/** a node of the laid-out ring: x is its angle, y its radius; leaves keep the room to their neighbours */
export type HNode = HierarchyPointNode<TNode> & { sn?: number; sp?: number; p0?: number }

/** traffic between two places on one channel, as the ring draws it */
export interface VEdge {
  k: string
  s: TNode
  t: TNode
  m: number
  count: number
  links: Link[]
  d?: string
}

/** the ring's geometry, from layout() */
export interface Geometry {
  W: number
  H: number
  R: number
  dx: number
  r0: number
  bands: [number, number][]
  named: Set<number>
  tw: number
  tg: number
  ringIn: number
  rLabel: number
  markW: number
  labelSpace: number
  cap: number
  LF: number
  LH: number
  step: number
  narrow: boolean
  hier: HNode
  leaves: HNode[]
  maxCount: number
}

/* ---------- the analysis ---------- */
export interface RelayHop {
  u: Entity
  ms: number[] | null
  m: number | null
  usedBy?: Map<number, number>
  used?: number
}
export interface TStep {
  p: Person
  L: Link | null
  Ls?: Link[]
}
/** a route through people, as Trace finds it */
export interface TPath {
  steps: TStep[]
  hops: number
  shadow: number
  sig: string
}

export interface ShadowItem {
  kind: 'shadow'
  u: Entity
  v: Entity
  m: number
  msgs: number
  links: Link[]
  people: Set<Person>
  lacking: Set<Entity>
  common: number[]
  forced: boolean
}
export interface HqItem {
  kind: 'hq'
  u: Entity
  h: Entity
  msgs: number
  used: Map<number, number>
  route: TPath | null
  via: Entity[]
  relay: RelayHop[] | null
}
export interface GateItem {
  kind: 'gate'
  u: Entity
  p: Person
  msgs: number
}
export interface CutItem {
  kind: 'cut'
  p: Person
  lost: Person[]
  units: Entity[]
}
export interface IslandItem {
  kind: 'island' | 'quiet'
  people: Person[]
  units: Entity[]
  hqs: Entity[]
}
export interface FixItem {
  kind: 'fix'
  u: Entity
  m: number
  hq: number
  msgs: number
  items: (HqItem | ShadowItem)[]
  src?: FixItem
}
export type SpofItem = CutItem | GateItem
export type GapItem = ShadowItem | HqItem | GateItem | CutItem | IslandItem | FixItem
export type GapCat = 'gap' | 'shadow' | 'hq' | 'spof' | 'fix'

export interface Example {
  label: string
  stops: string[]
}
export interface Analysis {
  total: { msgs: number; shadow: number }
  cov: { units: number; msgs: number; shadow: number }[]
  staffed: Entity[]
  gaps: (IslandItem | HqItem)[]
  shadow: ShadowItem[]
  vertical: HqItem[]
  spof: SpofItem[]
  cut: CutItem[]
  gateways: GateItem[]
  islands: IslandItem[]
  quiet: Person[]
  fixes: FixItem[]
  flags: Map<Entity, GapItem[]>
  pflags: Map<Person, GapItem[]>
  entFlag: Map<Entity, number>
  examples: Example[]
  inMain: (p: Person) => boolean
}

/* ---------- Trace ---------- */
export interface EndP {
  ref: Ref
  people: Person[]
  units: Entity[]
  avail: Set<number>
}
export interface LegRes {
  F: EndP
  D: EndP
  overlap: boolean
  direct: { m: number; n: number; shadow: boolean }[]
  shared: number[]
  routes: TPath[]
  clean: TPath | null
  cleanIsFastest: boolean
  relay: RelayHop[] | null
  fixes: { u: Entity; m: number }[]
}
export type RouteIdx = number | 'clean' | 'direct' | 'relay' | 'none'
export interface Leg {
  from: string | null
  to: string | null
  ri: RouteIdx
  res: LegRes | null
}
export interface Route {
  id: number
  stops: (string | null)[]
  legs: Leg[]
  leg: number
  show: boolean
}
export interface TraceState {
  routes: Route[]
  active: number | null
  /** the what-if: channels taken away, entities made unavailable (ids), links taken down ("unit|unit|band") */
  avoid: Set<number>
  out: Set<string>
  ban: Set<string>
  /** the channel the cut-or-force answers force onto */
  force: number | null
  sanctioned: boolean
  pick: number | null
  edit: number | null
  nextId: number
}
export type LegStatus = 'unset' | 'same' | 'traced' | 'possible' | 'none'
export type RouteStatus =
  | { kind: 'hidden'; at: number }
  | { kind: 'unset' }
  | { kind: 'none'; at: number }
  | { kind: 'possible'; at: number }
  | { kind: 'traced' }
export interface HopM {
  m: number
  n?: number
  shadow?: boolean
  L?: Link
}
export interface RouteView {
  kind: 'relay' | 'direct' | 'observed' | 'overlap' | 'none'
  nodes: Ref[]
  hops: { ms: HopM[] }[]
}

/* ---------- Gaps ---------- */
export interface GapsState {
  cat: GapCat
  sel: { cat: GapCat; i: number } | null
  filter: string | null
  more: boolean
}

/* ---------- DADR ---------- */
export type OodaTab = 'findings' | 'stress' | 'threads' | 'routes'
export interface OodaState {
  title: string
  stages: string[][]
  loop: boolean
  avoid: Set<number>
  out: Set<string>
  sel: string | null
  dia: string | null
  text: boolean
  tab: OodaTab
}
/** a stretch of a route between two places of the board */
export interface OoSeg {
  key: string
  a: string
  b: string
  ms: Map<number, number>
  routes: FrameRoute[]
  same: boolean
  shadow: boolean
}
/** a unit on the way (◇) */
export interface OoDia {
  id: string
  ent: Ref
  routes: FrameRoute[]
}
export interface OoAnalysis {
  stress: Stress[]
  cuts: PersonCut[]
  findings: Finding[]
  verdict: Verdict
  threads: Threads | null
}
export interface OoRes {
  R: Frame
  trans: Frame['trans']
  segs: Map<string, OoSeg>
  dias: Map<string, OoDia>
  cuts: Map<string, FrameRoute[]>
  nr: NoRoute[]
  on: Map<string, number>
  an: OoAnalysis | null
}

/* ---------- the page ---------- */
export type Lens = 'explore' | 'structure' | 'trace' | 'gaps' | 'ooda'
/** the Frame tab (the lens 'ooda') builds either kind of frame: a DADR frame, or a Structure frame */
export type FrameKind = 'dadr' | 'structure'
/** the Frame tab's Structure frame: its title; the entities and people put on it (the chart shows them under the
 * formations above them, and nothing else); the boxes opened there (everything in them shown); a count of the changes
 * to what is on it (each puts the chart back in view); whether its text is shown, to copy by hand */
export interface OrgFrame {
  title: string
  only: Set<string>
  open: Set<string>
  v: number
  text: boolean
}
export type Base = number | 'unit' | 'person'
export interface UIState {
  lens: Lens
  base: Base
  /** the Detail level follows the data and the lens until the user picks one */
  baseAuto: boolean
  open: Set<string>
  closed: Set<string>
  autoOpen: Set<string>
  /** people a lens wants shown by name (a route's, a selection's): they get room on the ring */
  focusPeople: Set<Person>
  sel: string | null
  /** channels picked in the legend */
  lit: Set<number>
  trace: TraceState
  gaps: GapsState
  ooda: OodaState
  /** the services on the chart */
  groups: Set<string>
  /** either pane at full width */
  max: 'ring' | 'panel' | null
  /** the kind of frame the Frame tab shows, and its Structure frame (its DADR frame is ooda) */
  fkind: FrameKind
  org: OrgFrame
}

export interface DataInfo {
  /** where the data came from, in words */
  from: string
  /** what the adapter and the model had to put right or leave out */
  warnings: string[]
}
export interface GroupInfo {
  id: string
  name: string
  short: string | null
  n: number
}
export interface Focus {
  leaves: Set<string>
  named: Set<string>
  active: boolean
}
export type { Frame, FrameRoute }
