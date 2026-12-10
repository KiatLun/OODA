/* The mock API: the contract (contract/openapi.json) served the way the NestJS API should serve it. GET routes under
   /api/v1, plain JSON arrays, NestJS's default error body, and no CORS headers (NestJS sends none unless
   app.enableCors() is called). Its answers come from one of three places (sources.ts):
   - the bundled sample, by default: what the page is built and tested against, and a working example of every answer;
   - a folder of CSV files (data): an organisation of another shape, in the layout contract/CSV.md gives, to see it on
     the page with no database. The files are read again when they change;
   - Neo4j (neo4j): the reference graph model (contract/CSV.md) read with one fixed read-only query per route
     (neo4j.ts), which shows one way the backend can answer the contract from Neo4j.
   The same handler runs inside Vite (npm run dev:mock, vite-plugin.ts) and on its own (npm run mock-api, server.ts).
   delay: answer that slowly, to see the page's loading state
   fail "db": answer 503 as the backend should when Neo4j is down, to see the page's error state
   fail "forbidden": answer 403 on the data routes, as an Auth guard does for an account without access
   auth: the bearer token the data routes require, as a NestJS Auth guard would: without it they answer 401. /health
     stays open, as health checks usually do */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { neo4jSource, type Neo4jOptions } from './neo4j.ts'
import { csvSource, isRoute, sampleSource, Unavailable, type Source } from './sources.ts'

export interface MockOptions {
  base?: string
  delay?: number
  fail?: string
  auth?: string
  /** a folder of CSV files to answer from */
  data?: string
  /** Neo4j to answer from */
  neo4j?: Neo4jOptions
  /** or any other source */
  source?: Source
}

export function createMockApi(opt: MockOptions = {}) {
  const base = String(opt.base || '/api/v1').replace(/\/+$/, '')
  const source =
    opt.source ||
    (opt.neo4j ? neo4jSource(opt.neo4j) : opt.data ? csvSource(opt.data) : sampleSource())
  const send = (res: ServerResponse, status: number, body: unknown) => {
    const s = JSON.stringify(body)
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(s),
    })
    res.end(s)
  }
  // NestJS's answer for a route it does not have
  const notFound = (req: IncomingMessage, res: ServerResponse, p: string) =>
    send(res, 404, { statusCode: 404, message: `Cannot ${req.method} ${p}`, error: 'Not Found' })

  const signedIn = (req: IncomingMessage) => {
    const h = String(req.headers.authorization || ''),
      m = /^Bearer\s+(.+)$/i.exec(h.trim())
    return !!m && m[1] === opt.auth
  }

  const answer = async (req: IncomingMessage, res: ServerResponse) => {
    const p = new URL(req.url || '/', 'http://mock').pathname
    const name = p.startsWith(base + '/') ? p.slice(base.length + 1).replace(/\/+$/, '') : null
    if ((req.method !== 'GET' && req.method !== 'HEAD') || name == null)
      return notFound(req, res, p)
    if (name === 'health') {
      const up = opt.fail !== 'db' && (await source.health())
      return up
        ? send(res, 200, { status: 'ok', database: 'up', version: 'mock' })
        : send(res, 503, { status: 'error', database: 'down', version: 'mock' })
    }
    if (!isRoute(name)) return notFound(req, res, p)
    // NestJS's own bodies for UnauthorizedException and for a guard that says no
    if (opt.auth && !signedIn(req))
      return send(res, 401, { statusCode: 401, message: 'Unauthorized' })
    if (opt.fail === 'forbidden')
      return send(res, 403, { statusCode: 403, message: 'Forbidden resource', error: 'Forbidden' })
    if (opt.fail === 'db')
      return send(res, 503, {
        statusCode: 503,
        message: 'Neo4j is not reachable',
        error: 'Service Unavailable',
      })
    try {
      send(res, 200, await source.get(name))
    } catch (e) {
      if (e instanceof Unavailable)
        return send(res, 503, { statusCode: 503, message: e.message, error: 'Service Unavailable' })
      // NestJS's answer for an exception it was not told about; what it was goes to the log only
      console.error(`GET ${p}:`, e)
      send(res, 500, { statusCode: 500, message: 'Internal server error' })
    }
  }
  const handle = (req: IncomingMessage, res: ServerResponse) => {
    const go = () =>
      void answer(req, res).catch((e) => {
        console.error(e)
        if (!res.headersSent) send(res, 500, { statusCode: 500, message: 'Internal server error' })
      })
    if (opt.delay && opt.delay > 0) setTimeout(go, opt.delay)
    else go()
  }
  return Object.assign(handle, { source })
}

/** the options from the command line, then the environment:
 *    --port (PORT), --host (HOST), --data (DATA_DIR), --neo4j (NEO4J_URI, with NEO4J_USERNAME, NEO4J_PASSWORD and
 *    NEO4J_DATABASE), --delay, --fail, --auth
 *  "--name value" and "--name=value" both work, and so do the npm_config_<name> settings npm makes of the options
 *  when Windows PowerShell drops the "--" before npm sees it */
export function mockArgs(argv: string[], env: Record<string, string | undefined> = {}) {
  const args = argv.flatMap((a) => {
    const m = /^(--[a-z0-9]+)=([\s\S]*)$/.exec(a)
    return m ? [m[1], m[2]] : [a]
  })
  const get = (k: string) => {
    const i = args.indexOf('--' + k)
    if (i >= 0) return args[i + 1]
    const v = env['npm_config_' + k]
    return v && v !== 'true' ? v : undefined
  }
  const o: MockOptions & { port?: number; host?: string } = {}
  const port = get('port') ?? env.PORT,
    host = get('host') ?? env.HOST,
    data = get('data') ?? env.DATA_DIR,
    uri = get('neo4j') ?? env.NEO4J_URI
  if (port) o.port = +port
  if (host) o.host = host
  if (get('delay')) o.delay = +get('delay')!
  if (get('fail')) o.fail = get('fail')
  if (get('auth')) o.auth = get('auth')
  if (uri)
    o.neo4j = {
      uri,
      user: env.NEO4J_USERNAME || 'neo4j',
      password: env.NEO4J_PASSWORD || '',
      database: env.NEO4J_DATABASE || undefined,
    }
  else if (data) o.data = data
  return o
}
