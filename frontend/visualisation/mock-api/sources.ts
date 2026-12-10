/* Where the mock API's answers come from (handler.ts): the bundled sample, a folder of CSV files, or Neo4j (neo4j.ts).
   Each gives the answer to a route as the contract has it, and says whether its data can be read (/health). */
import { statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { CSV_FILES, readCsvDir } from './csv.ts'
import { loadSample, sampleToDto, type SampleDto } from './sample-to-dto.ts'

/** the routes with data, as the page reads them */
export const ROUTES = ['organisation', 'channels', 'entities', 'people', 'comms', 'frames'] as const
export type Route = (typeof ROUTES)[number]
export const isRoute = (s: string): s is Route => (ROUTES as readonly string[]).includes(s)

export interface Source {
  /** what the answers come from, for the log */
  name: string
  /** a route's answer */
  get(route: Route): Promise<unknown>
  /** whether the data can be read */
  health(): Promise<boolean>
  close?(): Promise<void>
}
/** the data cannot be read: the API answers 503 with this message, as NestJS does when Neo4j is down */
export class Unavailable extends Error {}

export function sampleSource(): Source {
  const dto = sampleToDto(loadSample())
  return { name: 'the bundled sample', get: async (r) => dto[r], health: async () => true }
}

/** a folder of CSV files (csv.ts has their layout), read again whenever one of them changes */
export function csvSource(dir: string, log: (s: string) => void = (s) => console.log(s)): Source {
  const at = resolve(dir)
  let seen = '',
    dto: SampleDto | null = null
  const read = (): SampleDto => {
    const now = CSV_FILES.map((f) => {
      try {
        return String(statSync(join(at, f + '.csv')).mtimeMs)
      } catch {
        return '-'
      }
    }).join()
    if (!dto || now !== seen) {
      const r = readCsvDir(at)
      dto = r.dto
      seen = now
      log(
        `Read ${dto.organisation.name} from ${at}: ${dto.entities.length} entities, ${dto.people.length} people, ${dto.comms.length} comms rows` +
          (r.warnings.length ? '\n  ' + r.warnings.join('\n  ') : '')
      )
    }
    return dto
  }
  try {
    read()
  } catch (e) {
    log((e as Error).message)
  }
  return {
    name: `the CSV files in ${at}`,
    get: async (r) => {
      try {
        return read()[r]
      } catch (e) {
        throw new Unavailable((e as Error).message)
      }
    },
    health: async () => {
      try {
        read()
        return true
      } catch {
        return false
      }
    },
  }
}
