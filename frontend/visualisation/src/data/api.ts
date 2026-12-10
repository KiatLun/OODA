/* The API client: reads the NestJS API (contract/openapi.json). Every route is a GET that answers JSON: the page never
   writes, and never sends a query.
   Each call has a timeout, and every failure becomes an ApiError that says what happened:
     kind "network"  the API could not be reached at all;
     kind "timeout"  it did not answer in time;
     kind "http"     it answered with an error status (status, and NestJS's error body in body);
     kind "parse"    it answered, but not with JSON (an HTML page, usually: apiBaseUrl points at the wrong place).
   Signing in is the API's business (its Auth guard); the page only carries what the deployment gives it:
     credentials     the browser's cookies: "same-origin" (fetch's default) sends them to an API on the page's own
                     origin; "include" to an API on another origin too (that API must then allow credentials, CORS)
     token           a bearer token, sent as "Authorization: Bearer <token>" when there is one
   Runs in the browser and in Node (tools/check-contract.ts). */
import { API_ROUTES } from '../../contract/dto'

export type ApiErrorKind = 'network' | 'timeout' | 'http' | 'parse' | 'aborted'

export class ApiError extends Error {
  kind: ApiErrorKind = 'http'
  status = 0
  url = ''
  body: unknown = null
  constructor(
    message: string,
    info: { kind: ApiErrorKind; status?: number; url: string; body?: unknown; cause?: unknown }
  ) {
    super(message, info.cause !== undefined ? { cause: info.cause } : undefined)
    this.name = 'ApiError'
    this.kind = info.kind
    this.status = info.status ?? 0
    this.url = info.url
    this.body = info.body ?? null
  }
}

/** The routes the page needs, relative to the API's base URL; the keys are what fetchAll answers with. */
export const ROUTES = {
  organisation: API_ROUTES.organisation,
  channels: API_ROUTES.channels,
  entities: API_ROUTES.entities,
  people: API_ROUTES.people,
  comms: API_ROUTES.comms,
  frames: API_ROUTES.frames,
} as const
export type RouteKey = keyof typeof ROUTES

export const join = (base: string, path: string) =>
  String(base).replace(/\/+$/, '') + '/' + String(path).replace(/^\/+/, '')

export interface GetOpt {
  timeoutMs?: number
  signal?: AbortSignal
  /** fetch's credentials mode; "same-origin" when not given */
  credentials?: RequestCredentials
  /** a bearer token for the Authorization header; none sent when empty */
  token?: string | null
}

/** The request's headers: JSON, and the bearer token when there is one. */
export function headersFor(opt: GetOpt): Record<string, string> {
  const h: Record<string, string> = { Accept: 'application/json' }
  const t = (opt.token || '').trim()
  if (t) h.Authorization = /^bearer\s/i.test(t) ? t : 'Bearer ' + t
  return h
}

export async function getJson(base: string, path: string, opt: GetOpt = {}): Promise<unknown> {
  const url = join(base, path),
    ms = opt.timeoutMs || 30000,
    ctl = new AbortController(),
    outer = opt.signal
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    ctl.abort()
  }, ms)
  const stop = () => ctl.abort()
  if (outer) {
    if (outer.aborted) ctl.abort()
    else outer.addEventListener('abort', stop, { once: true })
  }
  try {
    let res: Response, text: string
    try {
      res = await fetch(url, {
        method: 'GET',
        headers: headersFor(opt),
        credentials: opt.credentials || 'same-origin',
        signal: ctl.signal,
      })
      text = await res.text()
    } catch (e) {
      if (timedOut)
        throw new ApiError(`${url} did not answer within ${Math.round(ms / 1000)} s.`, {
          kind: 'timeout',
          url,
        })
      if (ctl.signal.aborted)
        throw new ApiError(`${url}: the request was cancelled.`, { kind: 'aborted', url })
      throw new ApiError(`Could not reach ${url}.`, { kind: 'network', url, cause: e })
    }
    let body: unknown = null,
      json = false
    if (text) {
      try {
        body = JSON.parse(text)
        json = true
      } catch {
        /* not JSON: said below */
      }
    }
    if (!res.ok) {
      const m =
        body && typeof body === 'object' ? (body as { message?: unknown }).message : undefined
      const said = Array.isArray(m) ? m.join('; ') : typeof m === 'string' ? m : ''
      throw new ApiError(
        `${url} answered ${res.status}${res.statusText ? ' ' + res.statusText : ''}${said ? ': ' + said : ''}.`,
        { kind: 'http', status: res.status, url, body }
      )
    }
    if (!json) {
      const type = (res.headers.get('content-type') || '').split(';')[0]
      throw new ApiError(
        `${url} did not answer with JSON${type ? ' (it sent ' + type + ')' : ''}.`,
        { kind: 'parse', status: res.status, url }
      )
    }
    return body
  } finally {
    clearTimeout(timer)
    if (outer) outer.removeEventListener('abort', stop)
  }
}

/** Everything the page is built from, fetched side by side. The first failure cancels the other requests and is the one thrown. */
export async function fetchAll(base: string, opt: GetOpt = {}): Promise<Record<RouteKey, unknown>> {
  const ctl = new AbortController(),
    keys = Object.keys(ROUTES) as RouteKey[]
  const vals = await Promise.all(
    keys.map((k) =>
      getJson(base, ROUTES[k], { ...opt, signal: ctl.signal }).catch((e) => {
        ctl.abort()
        throw e
      })
    )
  )
  return Object.fromEntries(keys.map((k, i) => [k, vals[i]])) as Record<RouteKey, unknown>
}

/** GET /health, to tell an API that is down from a database that is down. */
export async function health(
  base: string,
  opt: GetOpt = {}
): Promise<{ reachable: boolean; status: number; body: unknown }> {
  try {
    return {
      reachable: true,
      status: 200,
      body: await getJson(base, API_ROUTES.health, { timeoutMs: 5000, ...opt }),
    }
  } catch (e) {
    const a = e as ApiError
    return { reachable: a.kind === 'http', status: a.status, body: a.body }
  }
}
