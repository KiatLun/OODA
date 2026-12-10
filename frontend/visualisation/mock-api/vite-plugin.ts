/* `npm run dev:mock`: the mock API inside Vite's dev server, on the page's own origin (/api/v1), so the page reads the
   sample exactly as it will read the NestJS API. MOCK_DELAY=1500 answers slowly; MOCK_FAIL=db answers as the API
   should when Neo4j is down, MOCK_FAIL=forbidden as an Auth guard that turns the account away; MOCK_AUTH=<token>
   wants "Authorization: Bearer <token>" on every data route, and answers 401 without it. */
import type { Plugin } from 'vite'
import { createMockApi, type MockOptions } from './handler.ts'

export function mockApi(opt: MockOptions = {}): Plugin {
  return {
    name: 'oa4-mock-api',
    configureServer(server) {
      const handle = createMockApi(opt)
      server.middlewares.use((req, res, next) => {
        const u = req.url || ''
        if (u === '/api' || u.startsWith('/api/')) handle(req, res)
        else next()
      })
      server.httpServer?.once('listening', () => {
        server.config.logger.info(
          `  /api: the mock API over the sample${opt.fail ? ' (failing: ' + opt.fail + ')' : ''}${opt.delay ? ' (delay ' + opt.delay + ' ms)' : ''}${opt.auth ? ' (a bearer token required)' : ''}`
        )
      })
    },
  }
}
