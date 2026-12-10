/* npm run fixtures: writes contract/fixtures/*.json, the exact answer each route should give for the bundled sample,
   one file per route, one row per line (so a diff shows the rows that differ). */
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { loadSample, sampleToDto } from './sample-to-dto'

const FIXTURES = fileURLToPath(new URL('../contract/fixtures/', import.meta.url))
const listJson = (rows: unknown[]) =>
  '[\n' + rows.map((r) => '  ' + JSON.stringify(r)).join(',\n') + '\n]\n'

const dto = sampleToDto(loadSample())
mkdirSync(FIXTURES, { recursive: true })
for (const [k, v] of Object.entries(dto)) {
  writeFileSync(
    join(FIXTURES, k + '.json'),
    Array.isArray(v) ? listJson(v) : JSON.stringify(v, null, 2) + '\n'
  )
  console.log(`contract/fixtures/${k}.json  ${Array.isArray(v) ? v.length + ' rows' : 'object'}`)
}
