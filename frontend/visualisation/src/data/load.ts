/* Where the page's data comes from, and what to say when it does not come: the NestJS API at apiBaseUrl
   (public/config.js), read through api.ts and turned into the page's JSON by adapter.ts. */
import { fetchAll, health, ApiError, type GetOpt } from './api'
import { toRaw } from './adapter'
import type { RawData } from '../core/types'

/** A bearer token, or where the page gets one each time it loads (from the app that signed the analyst in). */
export type TokenSource =
  | string
  | null
  | (() => string | null | undefined | Promise<string | null | undefined>)

export interface Config {
  apiBaseUrl: string
  requestTimeoutMs: number
  /** the browser's cookies: "same-origin" sends them to an API on the page's origin, "include" to another origin too */
  credentials: RequestCredentials
  /** sent as "Authorization: Bearer <token>"; a function is asked again on every load, so a fresh token is used */
  authToken: TokenSource
  /** where to sign in, offered when the API answers 401; {returnTo} in it becomes this page's address */
  signInUrl: string
}
declare global {
  interface Window {
    OA_CONFIG?: Partial<Config>
  }
}

const DEFAULTS: Config = {
  apiBaseUrl: '/api/v1',
  requestTimeoutMs: 30000,
  credentials: 'same-origin',
  authToken: null,
  signInUrl: '',
}
const CREDENTIALS: RequestCredentials[] = ['same-origin', 'include', 'omit']
const obj = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}

/** public/config.js, over the defaults */
export function config(): Config {
  const c: Config = {
    ...DEFAULTS,
    ...(typeof window !== 'undefined' ? window.OA_CONFIG || {} : {}),
  }
  if (!CREDENTIALS.includes(c.credentials)) c.credentials = 'same-origin'
  return c
}

/** The token for this load: config's string, or what its function answers now. A function that fails gives none,
    so the API's own 401 says what is wrong. */
export async function tokenOf(c: Pick<Config, 'authToken'>): Promise<string | null> {
  const t = c.authToken
  try {
    const v = typeof t === 'function' ? await t() : t
    return typeof v === 'string' && v.trim() ? v.trim() : null
  } catch (e) {
    console.warn('config.js: authToken() failed', e)
    return null
  }
}

/** The options every call to the API is made with: timeout, cookies and token. */
export async function requestOpt(c: Config): Promise<GetOpt> {
  return { timeoutMs: c.requestTimeoutMs, credentials: c.credentials, token: await tokenOf(c) }
}

/** signInUrl, with {returnTo} filled in with this page's address; '' when there is none. */
export function signInHref(c: Pick<Config, 'signInUrl'>): string {
  const u = String(c.signInUrl || '').trim()
  if (!u) return ''
  const back = typeof location !== 'undefined' ? location.href : ''
  return u.replace(/\{returnTo\}/g, encodeURIComponent(back))
}

export interface Loaded {
  raw: RawData
  warnings: string[]
  /** where it came from, in words */
  from: string
  /** the organisation says its people and traffic are made up */
  isSample: boolean
}

/** raw is the JSON the page reads (meta, mediums, entities, people, comms); warnings what the adapter had to put right or leave out. */
export async function load(c: Config = config()): Promise<Loaded> {
  const answers = await fetchAll(c.apiBaseUrl, await requestOpt(c))
  const { raw, warnings } = toRaw(answers)
  return {
    raw,
    warnings,
    from: 'the API at ' + c.apiBaseUrl,
    isSample: raw.meta?.isSample === true,
  }
}

/** What went wrong, for whoever is at the screen; signIn is where to sign in, when that is the way out. */
export interface Explained {
  title: string
  detail: string
  hint: string
  signIn?: string
}

/** What went wrong, in words for whoever is at the screen. */
export async function explain(e: unknown, c: Config = config()): Promise<Explained> {
  const base = c.apiBaseUrl,
    detail = String((e as Error)?.message || e)
  const name = (e as Error)?.name
  if (name === 'ContractError')
    return {
      title: 'The API answered in a shape the page cannot read',
      detail,
      hint: 'Its answers should match contract/openapi.json: tools/check-contract.ts says where they differ.',
    }
  if (!(e instanceof ApiError) && name !== 'ApiError')
    return { title: 'The data could not be read', detail, hint: '' }
  const a = e as ApiError
  if (a.kind === 'timeout')
    return {
      title: 'The API is taking too long to answer',
      detail,
      hint: 'Try again. If it keeps happening, a query behind the API may be stuck.',
    }
  if (a.kind === 'network')
    return {
      title: 'The API is not reachable',
      detail,
      hint: `Check that the backend is running, and that ${base} in config.js is where it answers.`,
    }
  if (a.kind === 'parse')
    return {
      title: 'The API did not answer with JSON',
      detail,
      hint: `${base} in config.js may point at a web page rather than at the API. A sign-in page sent instead of the data gives this too.`,
    }
  if (a.status === 401) {
    const signIn = signInHref(c),
      had = !!(await tokenOf(c))
    return {
      title: had ? 'Your sign-in was not accepted' : 'You need to sign in to see this data',
      detail,
      hint:
        (had ? 'It may have expired. ' : '') +
        (signIn
          ? 'Sign in, then try again.'
          : 'Sign in where your organisation signs you in to the API, then try again.'),
      ...(signIn ? { signIn } : {}),
    }
  }
  if (a.status === 403)
    return {
      title: 'Your account may not see this data',
      detail,
      hint: 'You are signed in, but the API does not let this account read the organisation. Ask whoever runs the API for access.',
    }
  if (a.status === 502 || a.status === 504)
    return {
      title: 'The backend is not reachable',
      detail,
      hint: 'The page is served, but the API behind it is not answering: start the backend, or run the page on the mock API (npm run dev:mock).',
    }
  if (a.status === 404)
    return {
      title: 'The API has no such route',
      detail,
      hint: 'The API should serve every route of contract/openapi.json under /api/v1 (global prefix "api", URI versioning, version 1).',
    }
  const h = await health(base, await requestOpt(c)),
    hb = obj(h.body)
  // the contract's own answer ({ database: 'down' }), or @nestjs/terminus's ({ error: { neo4j: { status: 'down' } } })
  const indicators = Object.entries({ ...obj(hb.details), ...obj(hb.error) })
  if (
    hb.database === 'down' ||
    indicators.some(([k, v]) => /neo4j|database|^db$/i.test(k) && obj(v).status === 'down')
  )
    return {
      title: 'The database is not reachable',
      detail,
      hint: 'The API is up, but it cannot reach Neo4j. Frames you built are kept in this browser. Try again once the database is back.',
    }
  return {
    title: `The API answered with an error${a.status ? ' (' + a.status + ')' : ''}`,
    detail,
    hint: '',
  }
}
