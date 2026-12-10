/* Writes an organisation as CSV files, in the layout contract/CSV.md gives (the layout an organisation's data arrives
   in, for Neo4j's LOAD CSV):
     npm run csv -- --out=<folder>                 the bundled sample
     npm run csv -- --shape=deep --out=<folder>    an organisation of another shape (tools/orgs.ts):
                                                   flat, two, deep, ragged, roots, channels or typed
   `npm run mock-api -- --data=<folder>` then serves it as the API would, and `npm run check:data <folder>` checks it.
   Write the options with "=": Windows PowerShell drops the "--" before npm sees it, and npm then hands them on as its
   own settings (npm_config_<name>). */
import { writeCsvDir } from '../mock-api/csv.ts'
import { loadSample, sampleToDto } from '../mock-api/sample-to-dto.ts'
import { SHAPES, makeOrg, shape } from './orgs.ts'

const argv = process.argv.slice(2).flatMap((a) => {
  const m = /^(--[a-z]+)=([\s\S]*)$/.exec(a)
  return m ? [m[1], m[2]] : [a]
})
const opt = (k: string) => {
  const i = argv.indexOf('--' + k)
  if (i >= 0) return argv[i + 1]
  const v = process.env['npm_config_' + k]
  return v && v !== 'true' ? v : undefined
}
const usage = `Usage: npm run csv -- --out=<folder> [--shape=${SHAPES.map((s) => s.id).join('|')}]`
if (argv.includes('--help')) {
  console.log(usage)
  process.exit(0)
}
const id = opt('shape'),
  out = opt('out')
if (!out) {
  console.error('Say where to write the files.\n' + usage)
  process.exit(2)
}
let dto
try {
  dto = id ? makeOrg(shape(id)) : sampleToDto(loadSample())
} catch (e) {
  console.error((e as Error).message + `: the shapes are ${SHAPES.map((s) => s.id).join(', ')}.`)
  process.exit(2)
}
const files = writeCsvDir(out, dto)
console.log(
  `${dto.organisation.name}: ${dto.entities.length} entities, ${dto.people.length} people, ${dto.comms.length} comms rows, ${dto.frames.length} example frames`
)
for (const f of files) console.log('  wrote ' + f)
