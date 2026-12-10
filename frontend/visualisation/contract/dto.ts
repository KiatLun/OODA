/**
 * The OA-4 visualisation's API contract, as TypeScript types for the NestJS side.
 *
 * Mirrors contract/openapi.json, which is the reference: if the two ever disagree, openapi.json wins.
 * Every route is a GET under /api/v1 (global prefix "api", URI versioning, version "1") and returns JSON.
 *
 * Use these as controller return types, or implement them in your own DTO classes:
 *   export class EntityResponse implements EntityDto { @ApiProperty() id!: string; ... }
 *
 * Rules that the types alone cannot say (contract/README.md has the rest):
 * - Ids are the domain ids of the source data ("ch-ei-hq", "p0022"), never Neo4j's elementId, and stay the same
 *   between calls.
 * - Numbers are plain JSON numbers. Neo4j Integers ({ low, high }) must be converted before they leave the API.
 * - Lists are plain arrays with every row: no paging, no envelope.
 * - Optional fields may be left out or sent as null.
 * - Return plain objects built from these types, not Neogma instances.
 */

/** Where each route lives, relative to the API's base URL (/api/v1). */
export const API_ROUTES = {
  health: 'health',
  organisation: 'organisation',
  channels: 'channels',
  entities: 'entities',
  people: 'people',
  comms: 'comms',
  frames: 'frames',
} as const

/** GET /health: 200 when the API and Neo4j are up, 503 (same body) when Neo4j is not reachable. */
export interface HealthDto {
  status: 'ok' | 'error'
  /** Whether a trivial query against Neo4j answered. */
  database?: 'up' | 'down'
  version?: string | null
}

/** GET /organisation */
export interface OrganisationDto {
  /** Shown in the header. */
  name: string
  /** Where the data comes from, in a sentence. */
  note?: string | null
  /** true when the people and traffic are fictional: the header then says so. */
  isSample?: boolean | null
  /** Names of the detail levels, counted from the level below the top-level groups (or below the top) down. */
  levels?: LevelDto[] | null
  /**
   * The entity types (EntityDto.type) of the top-level groups that the page's filter switches on and off, such as
   * ["service"] or ["command"]. The top entity's children of these types become the groups, when there are at least
   * two; case is ignored. Without it: "service" and "group". With several top entities, they are the groups.
   */
  groupTypes?: string[] | null
  /** The two people whose route the Trace tab opens with. Without it the page picks a pair. */
  defaultTrace?: TracePairDto | null
}

export interface LevelDto {
  name: string
  /** What the level folds the org chart into, shown on hover. */
  hint?: string | null
}

export interface TracePairDto {
  /** A person id. */
  fromId: string
  /** A person id. */
  toId: string
}

/** GET /channels returns ChannelDto[] */
export interface ChannelDto {
  id: string
  name: string
  /** A few words, shown with the name ("voice calls"). */
  description?: string | null
  /** Position in the legend, from 0. Each channel's colour follows its position, so keep it stable. */
  order: number
}

/** GET /entities returns EntityDto[]: every entity of the org chart, the top one included. */
export interface EntityDto {
  id: string
  name: string
  /** Used where the full name does not fit. */
  shortName?: string | null
  /** Free text: service, hospital, health district, ward, hq… */
  type: string
  /** The entity it belongs to; null for the top entity only. */
  parentId: string | null
  /** Position among the entities with the same parent, from 0. Sets the order of the org chart round the ring. */
  order: number
  /** The channels this unit or HQ is set up for; an empty array when none. Nothing is inherited. */
  channelIds: string[]
}

/** GET /people returns PersonDto[] */
export interface PersonDto {
  id: string
  name: string
  role?: string | null
  /** The unit or HQ they belong to. */
  unitId: string
}

/** GET /comms returns CommsLinkDto[]: the traffic on record. It has no direction. */
export interface CommsLinkDto {
  /** A person id, or an entity id for traffic on record only for a whole unit. */
  sourceId: string
  /** A person id, or an entity id for traffic on record only for a whole unit. */
  targetId: string
  channelId: string
  /** Messages on record, at least 1, as a plain JSON number. */
  count: number
}

/** Four lists of person or entity ids, in loop order: Observe (Detect), Orient (Assess), Decide, Act (Respond). */
export type FrameStages = [string[], string[], string[], string[]]

/** GET /frames returns FrameDto[]: example frames, offered as starting points. May be empty. */
export interface FrameDto {
  id: string
  title: string
  /** For the example's button. */
  shortTitle?: string | null
  note?: string | null
  stages: FrameStages
  /** Whether the board draws Act back to Observe. Default false. */
  loop?: boolean | null
}

/** NestJS's default error body (HttpException), which the page reads on any error. */
export interface ApiErrorDto {
  statusCode: number
  message: string | string[]
  error?: string
}
