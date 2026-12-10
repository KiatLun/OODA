/* Checks a running API against the contract (contract/openapi.json), the way the page will use it. The checks
   themselves are in tools/contract-check.ts, the command line in tools/check-args.ts.

     npm run check:contract -- [base URL] [--sample] [--token=<t>] [--header="Name: value"] [--origin=<url> [--credentials]]
     npm run check:contract -- --data=<folder>   a folder of CSV files (contract/CSV.md), checked as the page will
                                                 read it once the database has loaded it
     npm run check:mock         the mock API over the sample, checked and compared with the sample (a self-test)

   base URL       where the routes start: http://localhost:8080/api/v1 when not given (or OA_API_URL)
   --sample       also compare the answers with the bundled sample: a backend loaded with it should match it exactly
   --token        a bearer token, for an API behind an Auth guard (or OA_API_TOKEN). With --mock, the mock wants it
   --header       any other header to send, such as a session cookie: --header="Cookie: sid=…" (may be repeated)
   --origin       the origin the page is served from, when that is not the API's own: checks the API's CORS answers
   --credentials  with --origin: the page sends cookies to the API (config.js credentials: "include")

   A value may also follow its option after a space (--token <t>), except in Windows PowerShell (see check-args.ts).
   Exit code 0 when every check passes, 1 when one fails, 2 for a mistake on the command line. */
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { resolve } from 'node:path'
import { createMockApi } from '../mock-api/handler'
import { HELP, parseArgs } from './check-args'
import { checkContract } from './contract-check'

const raw = process.argv.slice(2)
if (raw.includes('--help') || raw.includes('-h')) {
  console.log(HELP)
  process.exit(0)
}
const p = parseArgs(raw, process.env)
if (!p.ok) {
  console.error(p.error + '\n\n' + HELP)
  process.exit(2)
}
const o = p.args

let base = o.base
const server = o.mock
  ? createServer(createMockApi({ auth: o.token || undefined }))
  : o.data
    ? createServer(createMockApi({ data: o.data }))
    : null
if (server) {
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`
}
try {
  const r = await checkContract({
    base,
    what: o.data ? `the CSV files in ${resolve(o.data)}, as the API would serve them,` : undefined,
    sample: o.sample,
    token: o.token,
    headers: o.headers,
    origin: o.origin,
    credentials: o.credentials,
    log: (s) => console.log(s),
  })
  process.exitCode = r.failed ? 1 : 0
} finally {
  server?.close()
}
