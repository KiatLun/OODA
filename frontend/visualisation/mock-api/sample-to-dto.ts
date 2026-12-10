/* The sample as the API should serve it: the bundled sample (sample-data.json, in the page's own format) turned into
   the contract's answers (contract/openapi.json). The mock API serves these, tools/check-contract.ts --sample compares
   a real API with them, and `npm run fixtures` writes them to contract/fixtures/, one file per route, as the exact
   answers a backend loaded with the sample should give. */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type {
  ChannelDto,
  CommsLinkDto,
  EntityDto,
  FrameDto,
  FrameStages,
  OrganisationDto,
  PersonDto,
} from '../contract/dto'
import type { RawData } from '../src/core/types'

export const SAMPLE = fileURLToPath(new URL('../sample-data.json', import.meta.url))
export const loadSample = (): RawData => JSON.parse(readFileSync(SAMPLE, 'utf8'))

export interface SampleDto {
  organisation: OrganisationDto
  channels: ChannelDto[]
  entities: EntityDto[]
  people: PersonDto[]
  comms: CommsLinkDto[]
  frames: FrameDto[]
}

export function sampleToDto(raw: RawData): SampleDto {
  const m = raw.meta || {}
  // an entity's order is its place among the entities with the same parent, as the sample lists them
  const seen = new Map<string, number>()
  const orderUnder = (parent: string | null | undefined) => {
    const k = parent == null ? '' : String(parent),
      n = seen.get(k) || 0
    seen.set(k, n + 1)
    return n
  }
  return {
    organisation: {
      name: m.name || 'Organisation',
      note: m.note || null,
      isSample: true,
      levels: (m.levels || []).map((l) =>
        typeof l === 'string'
          ? { name: l, hint: null }
          : { name: l.name || '', hint: l.hint || null }
      ),
      groupTypes: m.groupTypes && m.groupTypes.length ? m.groupTypes.map(String) : null,
      defaultTrace: m.demoTrace
        ? { fromId: String(m.demoTrace.from), toId: String(m.demoTrace.to) }
        : null,
    },
    channels: (raw.mediums || []).map((c, i) => ({
      id: c.id,
      name: c.name || c.id,
      description: c.range || null,
      order: i,
    })),
    entities: raw.entities.map((e) => ({
      id: e.id,
      name: e.name || e.id,
      shortName: e.short || null,
      type: e.type || 'team',
      parentId: e.parent == null ? null : e.parent,
      order: orderUnder(e.parent),
      channelIds: e.mediums || [],
    })),
    people: raw.people.map((p) => ({
      id: p.id,
      name: p.name || p.id,
      role: p.role || null,
      unitId: p.unit || '',
    })),
    comms: raw.comms.map((c) => ({
      sourceId: c.source,
      targetId: c.target,
      channelId: c.medium,
      count: c.count ?? 1,
    })),
    frames: (m.oodaExamples || []).map((f) => ({
      id: f.id || '',
      title: f.title || '',
      shortTitle: f.short || null,
      note: f.note || null,
      stages: f.stages as FrameStages,
      loop: !!f.loop,
    })),
  }
}
