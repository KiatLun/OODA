/* Loading the data: the model a lens works on (the whole organisation, or the services the filter keeps) with its
   Detail levels and analysis worked out once, the search index, and boot(), which reads the organisation from the API
   (src/data/load.ts) and says what went wrong when it does not come. */
import { create } from 'zustand'
import { buildModel } from '../core/model'
import type { Entity, RawData } from '../core/types'
import { config, explain, load as fetchData, type Explained } from '../data/load'
import { analyze } from './analysis'
import { groupNoun, groupsAdvice, levelDefsOf } from './levels'
import { crumbs, findGroups, grpOf, gShort, refOf, scopeRaw } from './groups'
import { ooExampleDef, ooFrom, ooRestore } from './ooda'
import { refresh } from './scene'
import { kindRestore, orgRestore } from './structure'
import {
  A,
  DATA,
  FIG,
  FULL,
  GROUPS,
  LEVELS,
  M,
  RAW,
  S,
  SCOPED,
  bump,
  newTraceState,
  ooEmpty,
  orgEmpty,
  ringApi,
  setA,
  setData,
  setFull,
  setGN,
  setGroups,
  setLevels,
  setM,
  setOoRes,
  setRaw,
  setSample,
  setScoped,
  useApp,
  useHover,
} from './state'
import { computeAllTraces, newRoute, REACH, SOLVE, WHATIF } from './trace'
import { TAU, plural, typeName } from './util'
import type { Base, DataInfo, Lens, Level, PageModel } from './types'

export const LENSES: Lens[] = ['explore', 'trace', 'gaps', 'structure', 'ooda']
const asPage = (raw: RawData): PageModel =>
  Object.assign(buildModel(raw), { groups: [], goff: 0 }) as PageModel

/* ---------- Detail levels: one per level of the organisation that has formations to fold, counted from the services
   (or the top) down, however many there are; meta.levels can name them (src/app/levels.ts) ---------- */
export function levelDefs(): Level[] {
  const meta = (FULL || M).meta || {}
  return levelDefsOf(M.ents.values(), M.goff, Array.isArray(meta.levels) ? meta.levels : [])
}
/** how many places the ring shows at level k (Infinity: every unit) */
export const leavesAt = (k: number) => {
  let c = 0
  const walk = (e: Entity) => {
    if (e !== M.root && (e.isUnit || e.depth >= k + M.goff)) {
      c++
      return
    }
    for (const x of e.kids) walk(x)
  }
  walk(M.root)
  return c
}
/* open at the deepest level that keeps the ring readable: every unit for a small organisation, else the level whose
   places still fit round the circle with room for their names. Building a frame or tracing a route wants every unit
   as a place of its own (zoom in for the names), and the Structure chart is the whole organisation, so the DADR,
   Trace and Structure lenses open at Units */
export function autoBase(): Base {
  if (S.lens === 'ooda' || S.lens === 'trace' || S.lens === 'structure') return 'unit'
  const W = FIG.W || 800,
    H = FIG.H || 600,
    R = Math.max(130, Math.min(W, H) / 2 - 6)
  const budget = Math.max(24, Math.min(90, Math.floor((TAU * R * 0.58) / 20)))
  if (M.units.length <= budget || !LEVELS.length) return 'unit'
  let k = 1
  while (k < LEVELS.length && leavesAt(k + 1) <= budget) k++
  return k
}

/* ---------- the models ---------- */
/** get a model ready, once: its services, Detail levels and analysis, kept on it */
function prepModel(m: PageModel) {
  if (m.prep) return
  const keep = M
  setM(m)
  m.groups = GROUPS.map((g) => m.ents.get(g.id)).filter((x): x is Entity => !!x)
  m.goff = m.groups.length ? m.groups[0].depth : 0
  m.prep = { levels: levelDefs(), A: analyze() }
  setM(keep)
}
/** the organisation for the services chosen in the filter (FULL when all of them are on) */
function setModel(m: PageModel) {
  setScoped(m)
  prepModel(m)
  setM(null)
  pickModel(false)
}
/* the model a lens works on: DADR always the whole organisation, since a frame holds what was put on it whatever the
   Services filter shows; every other lens the services chosen. Switching keeps each model's analysis, and traces
   Trace's routes again on the one it switches to */
export function pickModel(retrace = true) {
  const m = S.lens === 'ooda' && FULL ? FULL : SCOPED
  if (!m || M === m) return
  prepModel(m)
  setM(m)
  setLevels(m.prep!.levels)
  setA(m.prep!.A)
  WHATIF.clear()
  SOLVE.clear()
  REACH.clear()
  if (retrace) computeAllTraces()
}
/** rebuild everything (chart, analysis, routes) for the services chosen in the filter */
export function applyGroups() {
  const all = S.groups.size === GROUPS.length
  setModel(all ? FULL! : asPage(scopeRaw(RAW!, S.groups)))
  if (!all) SCOPED!.warn = []
  WHATIF.clear()
  for (const set of [S.open, S.closed])
    for (const id of [...set]) if (!SCOPED!.ents.has(id)) set.delete(id)
  if (S.sel && !refOf(S.sel)) S.sel = null
  useHover.setState({ leaf: null, edge: null })
  S.gaps = { cat: S.gaps.cat, sel: null, filter: null, more: S.gaps.more }
  if (S.baseAuto) S.base = autoBase()
  computeAllTraces()
}
/** a person or unit in a service the filter leaves out */
export const hiddenId = (id: string) => !!FULL && !M.people.has(id) && !M.ents.has(id)
/** put the service of a person or unit back on the chart; true when it was off */
export function showGroupOf(id: string) {
  const x = FULL && (FULL.people.get(id) || FULL.ents.get(id)),
    g = grpOf(x)
  if (!g || S.groups.has(g.id)) return false
  S.groups.add(g.id)
  applyGroups()
  return true
}

/* ---------- search: any part of a name, unit or role, over the whole organisation ---------- */
export interface Hit {
  id: string
  name: string
  nl: string
  ent: boolean
  sub: string
  hay: string
}
let IDX: Hit[] = []
function buildIndex() {
  IDX = []
  const F = FULL || M,
    multi = GROUPS.length > 1
  for (const e of F.ents.values())
    if (e !== F.root && e.nPeople)
      IDX.push({
        id: e.id,
        name: e.name,
        nl: e.name.toLowerCase(),
        ent: true,
        sub:
          typeName(e) +
          ' · ' +
          plural(e.nPeople, 'person', 'people') +
          (crumbs(e) ? ' · ' + crumbs(e) : ''),
        hay: (e.name + ' ' + (e.short || '') + ' ' + typeName(e)).toLowerCase(),
      })
  for (const p of F.people.values()) {
    const g = multi ? grpOf(p) : null
    IDX.push({
      id: p.id,
      name: p.name,
      nl: p.name.toLowerCase(),
      ent: false,
      sub: (p.role ? p.role + ' · ' : '') + p.unit.name + (g ? ' · ' + gShort(g) : ''),
      hay: (p.name + ' ' + p.role + ' ' + p.unit.name + ' ' + (g ? g.name : '')).toLowerCase(),
    })
  }
}
export function search(q: string, limit = 8): Hit[] {
  q = q.trim().toLowerCase()
  if (!q) return []
  const words = q.split(/\s+/),
    hits: [number, Hit][] = []
  for (const it of IDX) {
    if (!words.every((w) => it.hay.includes(w))) continue
    const sc = it.nl.startsWith(q)
      ? 0
      : it.nl.split(/\s+/).some((t) => t.startsWith(words[0]))
        ? 1
        : it.nl.includes(words[0])
          ? 2
          : 3
    hits.push([sc + (it.ent ? 0 : 0.5), it])
  }
  hits.sort((x, y) => x[0] - y[0] || x[1].name.localeCompare(y[1].name))
  return hits.slice(0, limit).map((h) => h[1])
}

/* ---------- putting data on screen ---------- */
/** the organisation, its services, the example routes and frame; the lens from the address. Returns the model's warnings */
function openData(raw: RawData, sample: boolean): string[] {
  const full = asPage(raw) // throws on data the model cannot read, before anything on screen is replaced
  setRaw(raw)
  setFull(full)
  const groups = findGroups(full),
    adv = groupsAdvice(full)
  // groups the data asked for and does not have: a data warning, so whoever deploys it hears of it
  if (adv?.warn) full.warn.push(adv.text)
  setGroups(groups.map((g) => ({ id: g.id, name: g.name, short: g.short || null, n: g.nPeople })))
  setGN(groupNoun(groups))
  S.groups = new Set(GROUPS.map((g) => g.id))
  S.baseAuto = true
  setModel(full)
  setSample(!!sample)
  S.open.clear()
  S.closed.clear()
  S.org = orgRestore(S.org.v + 1) || orgEmpty(S.org.v + 1)
  S.fkind = kindRestore()
  S.lit.clear()
  S.sel = null
  useHover.setState({ leaf: null, edge: null })
  S.gaps = { cat: 'shadow', sel: null, filter: null, more: false }
  S.base = autoBase()
  S.trace = newTraceState()
  WHATIF.clear()
  SOLVE.clear()
  REACH.clear()
  S.ooda = ooRestore() || ooFrom(ooExampleDef()) || ooEmpty()
  setOoRes(null, '')
  const three = A.examples.find((x) => x.stops.length > 2),
    gate = A.examples.find((x) => x.label.includes('gatekeeper'))
  if (sample && three) {
    newRoute(three.stops)
    if (gate) newRoute(gate.stops)
  } else if (A.examples[0]) newRoute(A.examples[0].stops)
  S.trace.active = S.trace.routes.length ? S.trace.routes[0].id : null
  buildIndex()
  ringApi.reset?.(false)
  // OA-4 opens on the DADR frame: building it, and seeing what it means, is what the page is for
  const h = location.hash.slice(1) as Lens
  S.lens = LENSES.includes(h) ? h : 'ooda'
  if (S.baseAuto) S.base = autoBase()
  refresh()
  return M.warn
}

/* ---------- boot: the organisation from the NestJS API, where public/config.js says ----------
   The page shows a loading state, then the data, or what went wrong and what to do about it.
   <html data-data="loading|ready|error"> says which, for anything that waits on the page. */
export interface BootState {
  apiBaseUrl: string
  why: Explained | null
}
export const useBoot = create<BootState>(() => ({ apiBaseUrl: '/api/v1', why: null }))
const setStatus = (s: 'loading' | 'ready' | 'error') => {
  document.documentElement.dataset.data = s
  useApp.setState({ status: s })
}

/** read the organisation and put it on screen; on the way in, and again on Try again */
export async function boot() {
  const c = config()
  useBoot.setState({ apiBaseUrl: c.apiBaseUrl })
  setStatus('loading')
  try {
    const got = await fetchData(c)
    const data: DataInfo = { from: got.from, warnings: got.warnings.slice() }
    setData(data)
    data.warnings.push(...openData(got.raw, got.isSample))
  } catch (e) {
    console.error(e)
    const why = await explain(e, c)
    setFull(null)
    setScoped(null)
    setM(null)
    useBoot.setState({ why })
    setStatus('error')
    bump()
    return
  }
  if (DATA.warnings.length)
    console.warn(`Data warnings about ${DATA.from}:\n- ` + DATA.warnings.join('\n- '))
  setStatus('ready')
  bump()
}
