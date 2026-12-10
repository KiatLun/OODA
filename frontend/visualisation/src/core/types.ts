/* The model OA-4 works on: the organisation as a tree of entities, the people in its units, and the links between
   people (messages on record, per channel). buildModel (model.ts) makes it from the JSON the adapter gives. */

/** A channel ("medium" in the data, "band" in the engine). Its index in Model.mediums is the number the links carry. */
export interface Medium {
  id: string
  name: string
  range: string
  color: string | null
}

/** An entity of the organisation: a service, a formation, a unit or an HQ. */
export interface Entity {
  id: string
  name: string
  /** the type in lower case ("service", "region", "hq"…); "team" when the data gives none */
  type: string
  kind: 'ent'
  kids: Entity[]
  /** the people in it, for a unit (an entity with no kids); empty for a formation */
  people: Person[]
  parent: Entity | null
  short: string | null
  /** the type as the data wrote it, for display */
  tl?: string | null
  /** the parent id the data gave */
  pid?: string | null
  /** the channel ids the data gave */
  mraw: unknown[] | null
  /** the row as the data gave it */
  extra?: unknown
  depth: number
  /** an HQ the model made for a formation that had channels or people of its own */
  auto?: boolean
  hqAuto?: Entity
  /** the units under it (itself, for a unit) */
  units: Entity[]
  nPeople: number
  isUnit?: boolean
  /** the channels a unit is set up for (units only: undefined on a formation) */
  avail?: Set<number>
  /** formations: the units under it with people, and the share of them set up for each channel */
  staffed?: number
  cov?: number[]
  /** set by the page's analysis: the HQ a unit reports to, and how many of its people talk outside it */
  reports?: Entity | null
  extPeople?: number
}

export interface Person {
  id: string
  name: string
  role: string
  kind: 'person'
  unit: Entity
  /** the channel ids the data gave for this person, if any */
  own: unknown[] | null
  adj: Link[]
  /** a stand-in for traffic on record only for a whole unit */
  virtual?: boolean
  avail: Set<number>
  depth: number
  parent: Entity
}

/** People and entities: what a stop, a frame card or a search hit can be. */
export type Ref = Entity | Person

/** Traffic between two people on one channel, both directions summed. a.id < b.id. */
export interface Link {
  a: Person
  b: Person
  m: number
  count: number
  lackA: boolean
  lackB: boolean
  /** off-plan: one of the two is not set up for the channel */
  shadow: boolean
  /** the solver's key for the link between the two units on this channel, cached */
  ck?: string
}

/** A detail level the data names (meta.levels), from the top-level groups (or the top) down. */
export type LevelDef = string | { name?: string; hint?: string }

/** An example DADR frame (meta.oodaExamples). */
export interface FrameDef {
  id?: string
  title?: string
  short?: string
  note?: string
  stages: string[][]
  loop?: boolean
  avoid?: number[]
  out?: string[]
}

export interface Meta {
  name?: string
  note?: string
  levels?: LevelDef[]
  /** the entity types of the top-level groups the filter switches on and off (organisation.groupTypes); none: service
   *  and group */
  groupTypes?: string[]
  /** the pair of people Trace opens with */
  demoTrace?: { from: string; to: string }
  oodaExamples?: FrameDef[]
  oodaExample?: FrameDef
  isSample?: boolean
  [k: string]: unknown
}

/** The JSON the model reads: what the adapter makes of the API's answers. */
export interface RawData {
  meta?: Meta
  mediums?: { id: string; name?: string; range?: string; color?: string }[]
  entities: {
    id: string
    name?: string
    type?: string
    parent?: string | null
    short?: string
    mediums?: string[]
  }[]
  people: { id: string; name?: string; unit?: string; role?: string; mediums?: string[] }[]
  comms: { source: string; target: string; medium: string; count?: number }[]
}

export interface Model {
  name: string
  meta: Meta
  root: Entity
  ents: Map<string, Entity>
  people: Map<string, Person>
  units: Entity[]
  mediums: Medium[]
  links: Link[]
  /** the links between two people, one per channel, keyed "a.id|b.id" */
  pairLinks: Map<string, Link[]>
  warn: string[]
  /** the number of channels */
  K: number
  byId(id: string): Ref | null
}
