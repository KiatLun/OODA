/* The organisation's own levels and names, worked out from the data whatever its shape. Nothing here knows the
   sample: an organisation two levels deep or ten, balanced or ragged, gets its own Detail levels, named its own way.
   - Detail levels: one per depth that has formations to fold, counted from the services (or the top) down. The data
     may name them (organisation.levels, in that order); a level it leaves unnamed is named after the formations at
     that depth when one kind makes up at least half of them ("Brigades"), else "Level 2".
   - The top-level groups the filter switches on and off: the top entity's children of the types the data names
     (organisation.groupTypes; "service" and "group" when it names none), or the top entities when there are several.
   - The group noun: what those groups are called ("services", "commands"), after their type, for every sentence that
     names them. */
import { andList, cap } from '../core/model'
import type { Entity, LevelDef, Meta } from '../core/types'
import type { Level } from './types'

/** a noun in the plural, by its last word: "clinic boat" → "clinic boats", "company" → "companies", "HQ" → "HQs",
 *  "branch" → "branches"; a word that ends in s is taken to be plural already ("services", "headquarters", "corps") */
export function pluralNoun(s: string): string {
  const m = /^(.*?)(\S+)(\s*)$/.exec(s)
  if (!m) return s
  const [, head, w, tail] = m
  const p = /^[A-Z0-9]{2,}$/.test(w)
    ? w + 's'
    : /(ss|x|z|ch|sh|us)$/i.test(w)
      ? w + 'es'
      : /[^aeiou]is$/i.test(w)
        ? w.slice(0, -2) + 'es'
        : /s$/i.test(w)
          ? w
          : /[^aeiou]y$/i.test(w)
            ? w.slice(0, -1) + 'ies'
            : w + 's'
  return head + p + tail
}
/** "a" or "an", by the first letter */
export const article = (w: string) => (/^[aeiou]/i.test(w) ? 'an' : 'a')

/** kinds of formation by how many there are, most first: the type as the data wrote it (its first spelling) */
function kinds(es: readonly Entity[]): { label: string; n: number }[] {
  const by = new Map<string, { label: string; n: number }>()
  for (const e of es) {
    const label = (e.tl || e.type || 'group').trim(),
      k = label.toLowerCase(),
      c = by.get(k)
    if (c) c.n++
    else by.set(k, { label, n: 1 })
  }
  return [...by.values()].sort((a, b) => b.n - a.n)
}

/** the Detail levels of an organisation: goff is the depth of its top-level groups (0 when there are none), given the
 *  names the data gives, from the groups down */
export function levelDefsOf(
  ents: Iterable<Entity>,
  goff: number,
  given: readonly LevelDef[] = []
): Level[] {
  const byK = new Map<number, Entity[]>()
  for (const e of ents) {
    const k = e.depth - goff
    if (e.isUnit || !e.kids.length || k < 1) continue
    const l = byK.get(k)
    if (l) l.push(e)
    else byK.set(k, [e])
  }
  const out: Level[] = [],
    used = new Set<string>()
  for (let k = 1; byK.has(k); k++) {
    const ks = kinds(byK.get(k)!),
      total = byK.get(k)!.length,
      g = given[k - 1]
    const gName = (typeof g === 'string' ? g : g && g.name ? String(g.name) : '').trim()
    const gHint = (g && typeof g === 'object' && g.hint ? String(g.hint) : '').trim()
    let name = gName || (ks[0].n * 2 >= total ? cap(pluralNoun(ks[0].label)) : `Level ${k}`)
    // two levels never share a name: the deeper one says which it is
    if (used.has(name.toLowerCase())) name = `${name} (level ${k})`
    used.add(name.toLowerCase())
    const hint =
      gHint ||
      'Fold into ' +
        ks
          .slice(0, 4)
          .map((x) => pluralNoun(x.label))
          .join(', ') +
        (ks.length > 4 ? ' and more' : '')
    out.push({ k, name, hint })
  }
  return out
}

/** the types of the top-level groups when the data names none (organisation.groupTypes) */
export const GROUP_TYPES: readonly string[] = ['service', 'group']
/** the types the data names for its top-level groups, in lower case; none: GROUP_TYPES */
export function groupTypesOf(meta: Meta | null | undefined): readonly string[] {
  const named =
    meta && Array.isArray(meta.groupTypes)
      ? meta.groupTypes
          .map((t) =>
            String(t ?? '')
              .trim()
              .toLowerCase()
          )
          .filter(Boolean)
      : []
  return named.length ? named : GROUP_TYPES
}
/** the entity's children that can be groups: what the data put there (not an HQ the page made, nor "Unassigned") */
const childrenOf = (r: Entity) => r.kids.filter((k) => !k.auto && k.id !== '__none')

/** the top-level groups the filter switches on and off: with no single top entity, the parts the data starts from;
 *  else the top's children of the group types (groupTypesOf), when there are at least two */
export function findGroups(m: { root: Entity; meta?: Meta }): Entity[] {
  const r = m.root
  if (r.id === '__root') return r.kids.filter((k) => k.id !== '__none')
  const types = new Set(groupTypesOf(m.meta))
  const gs = childrenOf(r).filter((k) => types.has(k.type))
  return gs.length > 1 ? gs : []
}

/** a word for whoever prepares the data when the organisation has no filter but may have meant one. A warning when
 *  organisation.groupTypes names types that fewer than two of the top's children have; a hint when it names none and
 *  the top has formations that could be groups; null when the filter has its groups, or nothing could be one */
export function groupsAdvice(m: {
  root: Entity
  meta?: Meta
}): { warn: boolean; text: string } | null {
  const r = m.root
  if (r.id === '__root' || findGroups(m).length) return null
  const kids = childrenOf(r),
    has = kinds(kids).map((k) => `${k.label} (${k.n})`)
  const theirs = has.length ? `they are typed ${andList(has)}` : 'it has none'
  const named = groupTypesOf(m.meta) !== GROUP_TYPES,
    types = groupTypesOf(m.meta).map((t) => `"${t}"`)
  if (named)
    return {
      warn: true,
      text: `organisation.groupTypes names ${andList(types)}, but fewer than two of the top entity's children have ${types.length > 1 ? 'those types' : 'that type'} (${theirs}), so the page shows no filter`,
    }
  if (kids.filter((k) => k.kids.length).length < 2) return null
  return {
    warn: false,
    text: `no filter: fewer than two of the top entity's children are typed ${types.join(' or ')} (${theirs}); to filter by them, name their type in organisation.groupTypes (the groupTypes column of organisation.csv)`,
  }
}

export interface Noun {
  one: string
  many: string
}
export const SERVICES: Noun = { one: 'service', many: 'services' }
/** what the top-level groups are called, in a sentence: their type when one kind makes up at least half of them,
 *  else "group" */
export function groupNoun(groups: readonly Entity[]): Noun {
  if (!groups.length) return SERVICES
  const top = kinds(groups)[0]
  const w = top.n * 2 >= groups.length ? top.label : 'group'
  const one = /^[A-Z0-9]{2,}\b/.test(w) ? w : w[0].toLowerCase() + w.slice(1)
  return { one, many: pluralNoun(one) }
}
