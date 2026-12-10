/* The mock API on its own port, as the NestJS API will run: http://127.0.0.1:8080/api/v1.
     npm run mock-api -- [--port=8080] [--data=<folder of CSV files> | --neo4j=bolt://127.0.0.1:7687] [--delay=300]
                         [--fail=db|forbidden] [--auth=<token>]
   With it running, `npm run dev` (the page proxying /api to http://localhost:8080) works exactly as it will on the real
   backend. `npm run dev:mock` runs the same mock inside Vite instead, with no second process.
   --data answers from a folder of CSV files in place of the sample (contract/CSV.md has their layout): another
   organisation on the page, with no database. --neo4j=<bolt URI> (or NEO4J_URI) reads Neo4j instead, loaded with the
   reference graph model, so it can stand in for the backend; PORT and HOST come from the environment too. */
import { createServer } from 'node:http'
import { createMockApi, mockArgs } from './handler.ts'

const o = { port: 8080, host: '127.0.0.1', ...mockArgs(process.argv.slice(2), process.env) }
const handle = createMockApi(o)
const server = createServer((req, res) => {
  res.on('finish', () => console.log(`${req.method} ${req.url} ${res.statusCode}`))
  handle(req, res)
}).listen(o.port, o.host, () => {
  console.log(
    `Mock API on http://${o.host}:${o.port}/api/v1, answering from ${handle.source.name}${o.fail ? ' (failing: ' + o.fail + ')' : ''}${o.delay ? ' (delay ' + o.delay + ' ms)' : ''}${o.auth ? ' (a bearer token required)' : ''}`
  )
})
// docker stop sends SIGTERM: close at once rather than wait to be killed
for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.once(sig, () => {
    server.close()
    void Promise.resolve(handle.source.close?.()).finally(() => process.exit(0))
  })
}
