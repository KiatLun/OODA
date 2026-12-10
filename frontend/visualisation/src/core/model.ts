/* OA-4 · model (OA-3's)
   Reads the same JSON as OA-2 (meta, mediums, entities, people, comms) and builds the graph the engine works on.
   The rules are OA-2's, so both POCs see the same network: bands are never inherited; bands or people placed on a
   formation become that formation's HQ unit; comms endpoints may be entity ids (unit-level traffic); counts for the
   same pair and band are summed; a link is off-plan when either person's unit is not equipped for its band.
   Runs in the browser and in Node (tests). */
import type { Entity, Link, Medium, Model, Person, Ref } from './types'

/* ---------- small helpers (the engine's wording: en-GB numbers, as they come) ---------- */
export const fmtN = (n: number) => Number(n).toLocaleString('en-GB')
export const pluralN = (n: number, one: string, many?: string) =>
  `${fmtN(n)} ${n === 1 ? one : many || one + 's'}`
export const andList = (a: string[]) =>
  a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]
export const other = (L: Link, p: Person) => (L.a === p ? L.b : L.a)
export const pairKey = (L: Link) => L.a.id + '|' + L.b.id
export const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s)

/** A binary min-heap of keys with values, for Dijkstra. */
export class Heap<V> {
  k: number[] = []
  v: V[] = []
  get size() {
    return this.k.length
  }
  push(k: number, v: V) {
    const K = this.k,
      V = this.v
    let i = K.length
    K.push(k)
    V.push(v)
    while (i > 0) {
      const p = (i - 1) >> 1
      if (K[p] <= k) break
      K[i] = K[p]
      V[i] = V[p]
      i = p
    }
    K[i] = k
    V[i] = v
  }
  pop(): [number, V] {
    const K = this.k,
      V = this.v,
      top: [number, V] = [K[0], V[0]],
      lk = K.pop()!,
      lv = V.pop()!,
      n = K.length
    if (n) {
      let i = 0
      for (;;) {
        let c = 2 * i + 1
        if (c >= n) break
        if (c + 1 < n && K[c + 1] < K[c]) c++
        if (K[c] >= lk) break
        K[i] = K[c]
        V[i] = V[c]
        i = c
      }
      K[i] = lk
      V[i] = lv
    }
    return top
  }
}

export const shortName = (x: Ref | null | undefined) =>
  x ? (x.kind === 'ent' && x.short) || x.name : ''

type Row = Record<string, unknown>

/* ---------- build ---------- */
export function buildModel(raw: unknown): Model {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new Error('Expected one JSON object with "entities", "people" and "comms" arrays.')
  const R = raw as Row
  const arr = (k: string): Row[] => (Array.isArray(R[k]) ? (R[k] as Row[]) : [])
  if (!arr('entities').length)
    throw new Error('No "entities" found. Each entity needs an id, a name and a parent.')
  const meta = (R.meta && typeof R.meta === 'object' ? R.meta : {}) as Model['meta']
  const warn: string[] = [],
    mediums: Medium[] = [],
    mIdx = new Map<string, number>()
  const med = (id: unknown, name?: unknown, color?: unknown, range?: unknown) => {
    const k = String(id)
    if (mIdx.has(k)) return mIdx.get(k)!
    mediums.push({
      id: k,
      name: String(name ?? k),
      range: range ? String(range) : '',
      color: typeof color === 'string' && /^#[0-9a-f]{3,8}$/i.test(color) ? color : null,
    })
    mIdx.set(k, mediums.length - 1)
    return mediums.length - 1
  }
  for (const m of arr('mediums')) if (m && m.id != null) med(m.id, m.name, m.color, m.range)

  const ents = new Map<string, Entity>()
  const mk = (id: string, name: string, type: string, extra?: Partial<Entity>): Entity => ({
    id,
    name,
    type,
    kind: 'ent',
    kids: [],
    people: [],
    parent: null,
    short: null,
    mraw: null,
    depth: 0,
    units: [],
    nPeople: 0,
    ...extra,
  })
  for (const e of arr('entities')) {
    if (!e || e.id == null) continue
    const id = String(e.id)
    if (ents.has(id)) {
      warn.push('Duplicate entity "' + id + '" skipped')
      continue
    }
    const tl = Array.isArray(e.type) ? null : e.type ? String(e.type) : null
    ents.set(
      id,
      mk(id, String(e.name ?? id), String(tl || 'team').toLowerCase(), {
        short: e.short ? String(e.short) : null,
        tl,
        pid: e.parent == null || e.parent === '' ? null : String(e.parent),
        mraw: Array.isArray(e.mediums) ? e.mediums : null,
        extra: e,
      })
    )
  }
  const tops: Entity[] = []
  for (const e of ents.values()) {
    const p = e.pid != null ? ents.get(e.pid) : null
    if (e.pid != null && !p)
      warn.push('Parent "' + e.pid + '" of "' + e.id + '" not found; placed at the top')
    if (p && p !== e) {
      e.parent = p
      p.kids.push(e)
    } else tops.push(e)
  }
  let root = tops[0]
  if (tops.length !== 1) {
    root = mk('__root', String(meta.name || 'Organisation'), 'group')
    ents.set(root.id, root)
    for (const t of tops) {
      t.parent = root
      root.kids.push(t)
    }
  }
  const seen = new Set<Entity>()
  const visit = (e: Entity, d: number) => {
    seen.add(e)
    e.depth = d
    for (const k of e.kids) if (!seen.has(k)) visit(k, d + 1)
  }
  visit(root, 0)
  for (const e of ents.values())
    if (!seen.has(e)) {
      if (e.parent) e.parent.kids = e.parent.kids.filter((k) => k !== e)
      e.parent = root
      root.kids.push(e)
      visit(e, 1)
      warn.push('Circular parents around "' + e.id + '"')
    }
  const hqOf = (e: Entity): Entity => {
    const own = e.kids.find((k) => k.type === 'hq' && !k.kids.length)
    if (own) {
      if (!own.mraw && e.mraw) own.mraw = e.mraw
      return own
    }
    if (e.hqAuto) return e.hqAuto
    const h = mk(e.id + '::hq', e.name + ' HQ', 'hq', {
      auto: true,
      mraw: e.mraw,
      depth: e.depth + 1,
    })
    h.parent = e
    e.kids.unshift(h)
    ents.set(h.id, h)
    e.hqAuto = h
    return h
  }
  for (const e of [...ents.values()]) if (e.kids.length && e.mraw && e.mraw.length) hqOf(e)
  const home = (e: Entity) => (e.kids.length ? hqOf(e) : e)

  // people get their channels and depth once the tree is final (below)
  type Draft = Omit<Person, 'avail' | 'depth' | 'parent'> & Partial<Person>
  const people = new Map<string, Person>()
  const draft = (p: Draft) => p as Person
  let lost: Entity | null = null
  for (const p of arr('people')) {
    if (!p || p.id == null) continue
    const id = String(p.id)
    if (people.has(id)) {
      warn.push('Duplicate person "' + id + '" skipped')
      continue
    }
    let u = ents.get(String(p.unit ?? p.team ?? p.entity ?? ''))
    if (!u) {
      if (!lost) {
        lost = mk('__none', 'Unassigned', 'team', { depth: 1, parent: root })
        root.kids.push(lost)
        ents.set(lost.id, lost)
      }
      u = lost
    }
    u = home(u)
    const per = draft({
      id,
      name: String(p.name ?? id),
      role: p.role ? String(p.role) : '',
      kind: 'person',
      unit: u,
      own: Array.isArray(p.mediums) ? p.mediums : null,
      adj: [],
    })
    u.people.push(per)
    people.set(id, per)
  }
  const end = (id: unknown): Person | null => {
    if (id == null) return null
    const k = String(id)
    if (people.has(k)) return people.get(k)!
    const e = ents.get(k)
    if (!e) return null
    const u = home(e),
      vid = u.id + '::self'
    if (!people.has(vid)) {
      const v = draft({
        id: vid,
        name: u.name + ' (unit-level)',
        role: 'Unit-level traffic',
        kind: 'person',
        unit: u,
        own: null,
        adj: [],
        virtual: true,
      })
      u.people.push(v)
      people.set(vid, v)
    }
    return people.get(vid)!
  }
  const pm = new Map<string, Link>()
  let bad = 0
  for (const c of arr('comms')) {
    if (!c) {
      bad++
      continue
    }
    const a = end(c.source ?? c.from),
      b = end(c.target ?? c.to),
      mid = c.medium ?? c.channel
    if (!a || !b || a === b || mid == null) {
      bad++
      continue
    }
    const m = med(mid),
      n = Number(c.count ?? 1)
    const [x, y] = a.id < b.id ? [a, b] : [b, a]
    const key = x.id + '|' + y.id + '|' + m
    let L = pm.get(key)
    if (!L)
      pm.set(key, (L = { a: x, b: y, m, count: 0, lackA: false, lackB: false, shadow: false }))
    L.count += Number.isFinite(n) && n > 0 ? n : 1
  }
  if (bad)
    warn.push(fmtN(bad) + ' comms rows skipped (unknown person, missing channel or self-link)')

  const units: Entity[] = []
  const fin = (e: Entity) => {
    e.kids.sort((a, b) => +(b.type === 'hq') - +(a.type === 'hq'))
    e.units = []
    e.nPeople = 0
    if (!e.kids.length) {
      e.isUnit = true
      e.avail = new Set((e.mraw || []).map((x) => med(x)))
      e.units.push(e)
      e.nPeople = e.people.length
      units.push(e)
    } else
      for (const k of e.kids) {
        k.depth = e.depth + 1
        fin(k)
        e.units.push(...k.units)
        e.nPeople += k.nPeople
      }
  }
  fin(root)
  for (const p of people.values()) {
    p.avail = p.own ? new Set(p.own.map((x) => med(x))) : p.unit.avail!
    p.depth = p.unit.depth + 1
    p.parent = p.unit
  }
  const links = [...pm.values()]
  for (const L of links) {
    L.lackA = !L.a.avail.has(L.m)
    L.lackB = !L.b.avail.has(L.m)
    L.shadow = L.lackA || L.lackB
    L.a.adj.push(L)
    L.b.adj.push(L)
  }
  const pairLinks = new Map<string, Link[]>()
  for (const L of links) {
    const k = L.a.id + '|' + L.b.id
    if (!pairLinks.has(k)) pairLinks.set(k, [])
    pairLinks.get(k)!.push(L)
  }
  // formations (OA-4's page): how many of their units have people, and the share of those set up for each channel
  const K = mediums.length
  for (const e of ents.values())
    if (!e.isUnit) {
      const st = e.units.filter((u) => u.people.length)
      e.staffed = st.length
      e.cov = mediums.map((_, k) =>
        st.length ? st.filter((u) => u.avail!.has(k)).length / st.length : 0
      )
    }

  // the top-level groups and the Detail levels are the page's to work out, from the data (src/app/levels.ts)
  return {
    name: String(meta.name || root.name),
    meta,
    root,
    ents,
    people,
    units,
    mediums,
    links,
    pairLinks,
    warn,
    K,
    byId: (id: string) => people.get(id) || ents.get(id) || null,
  }
}

/* ---------- what a person or a formation is set up for, and who is in it ---------- */
export const bandsOf = (x: Ref | null) => {
  if (!x) return new Set<number>()
  if (x.kind === 'person') return x.avail
  const s = new Set<number>()
  for (const u of x.units) if (u.people.length) for (const m of u.avail!) s.add(m)
  return s
}
export const peopleOf = (x: Ref | null): Person[] =>
  !x ? [] : x.kind === 'person' ? [x] : x.units.flatMap((u) => u.people)
