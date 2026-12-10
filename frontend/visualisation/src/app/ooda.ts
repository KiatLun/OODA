/* The DADR frame: four stages, Detect, Assess, Decide, Respond (OODA's Observe, Orient, Decide, Act). People, units or
   groups go in the stages (a click on the ring, a search in a stage, the buttons in any entity's details, or a drag
   between stages). The board draws how information gets from each stage to the next over the links on record, with
   the same route finding as Trace (core/engine.ts): for every entity, the route to the nearest entity of the next
   stage; for every entity of the next stage that no route has reached, the route from its nearest entity of this
   stage. Entities on the way that are not on the board show as ◇; an entity every route of a pair needs is a cut
   point. */
import {
  computeFrame,
  findings,
  personCuts,
  reach,
  stressCandidates,
  stressOne,
  verdict,
} from '../core/engine'
import type { FrameRoute, NoRoute, Transition } from '../core/engine'
import type { FrameDef, Person, Ref } from '../core/types'
import { OO, SEV_LBL } from './consts'
import { mName } from './groups'
import { hiddenId, showGroupOf } from './load'
import { endpoint } from './route'
import { FULL, M, OO_RES, OO_SIG, S, isSample, ooEmpty, setOoRes } from './state'
import { hiddenStop, outName } from './trace'
import { plural, typeName } from './util'
import type { OoAnalysis, OoDia, OodaState, OoRes, OoSeg } from './types'

export const ooRef = (id: string): Ref | null => M.people.get(id) || M.ents.get(id) || null
const ooKnown = (id: string) => !!(FULL && (FULL.people.has(id) || FULL.ents.has(id)))
export const ooStageOf = (id: string) => S.ooda.stages.findIndex((a) => a.includes(id))
export const ooCount = () => S.ooda.stages.reduce((n, a) => n + a.length, 0)
const ooKey = () => 'oa4-ooda:' + (FULL ? FULL.name : '')
export const ooEntOf = (id: string) =>
  id.startsWith('u:') ? M.ents.get(id.slice(2)) || null : ooRef(id)
export const ooName = (id: string) => {
  const x = ooEntOf(id)
  return x ? x.name : id
}
export function ooSub(x: Ref) {
  if (x.kind === 'person') return (x.role || 'Person') + ' · ' + (x.unit.short || x.unit.name)
  const par = x.parent && x.parent !== M.root ? x.parent.short || x.parent.name : ''
  return typeName(x) + (par ? ' · ' + par : '')
}
export function ooSave() {
  try {
    const o = S.ooda
    localStorage.setItem(
      ooKey(),
      JSON.stringify({
        title: o.title,
        stages: o.stages,
        loop: o.loop,
        avoid: [...o.avoid],
        out: [...o.out],
      })
    )
  } catch {
    /* storage can be switched off; the frame still works for this visit */
  }
}
export function ooFrom(
  v:
    | (Partial<FrameDef> & { title?: unknown; avoid?: unknown[]; out?: unknown[] })
    | null
    | undefined
): OodaState | null {
  if (!v || !Array.isArray(v.stages)) return null
  const seen = new Set<string>(),
    st = v.stages
  const stages = [0, 1, 2, 3].map((k) =>
    (Array.isArray(st[k]) ? st[k] : [])
      .map(String)
      .filter((id) => ooKnown(id) && !seen.has(id) && !!seen.add(id))
  )
  return Object.assign(ooEmpty(), {
    title: String(v.title || 'Untitled frame').slice(0, 120),
    stages,
    loop: !!v.loop,
    avoid: new Set(
      (v.avoid || []).filter(
        (m): m is number => Number.isInteger(m) && (m as number) >= 0 && (m as number) < M.K
      )
    ),
    out: new Set((v.out || []).map(String).filter(ooKnown)),
  })
}
export function ooRestore() {
  try {
    return ooFrom(JSON.parse(localStorage.getItem(ooKey()) || 'null'))
  } catch {
    return null
  }
}
/** the example frames: meta.oodaExamples (the same ones OA-1 and OA-3 load), or the single meta.oodaExample */
export const ooExamples = (): FrameDef[] => {
  const m = FULL && FULL.meta
  if (!m) return []
  if (Array.isArray(m.oodaExamples) && m.oodaExamples.length)
    return m.oodaExamples.filter((x) => x && Array.isArray(x.stages))
  return m.oodaExample ? [m.oodaExample] : []
}
export const ooExampleDef = (k = 0) => ooExamples()[k] || null
/** put an entity in stage k (or take it out with k = -1); an entity is in one stage at most */
export function ooPut(id: string, k: number) {
  const o = S.ooda,
    at = ooStageOf(id)
  if (at === k) {
    o.sel = id
    return
  }
  if (at >= 0) o.stages[at] = o.stages[at].filter((x) => x !== id)
  if (k >= 0 && k < 4) {
    o.stages[k].push(id)
    o.sel = id
  } else if (o.sel === id) o.sel = null
  o.dia = null
  if (k >= 0 && hiddenId(id)) showGroupOf(id)
  ooSave()
}
export function computeOoda(): OoRes {
  const o = S.ooda
  const sig = [
    M.people.size,
    M.links.length,
    [...S.groups].sort().join(','),
    o.loop,
    [...o.avoid].sort().join(','),
    [...o.out].sort().join(','),
    o.stages.map((a) => a.join(',')).join('|'),
  ].join('#')
  if (OO_RES && sig === OO_SIG) return OO_RES
  // the routes come from OA-3's engine (core/engine.ts), run on this page's own model: OA-2's rule (every entity to the
  // nearest entity of the next stage, and every one no route reached from its nearest), with what the what-if takes
  // out as well as the bands it takes away
  const R = computeFrame(M, { stages: o.stages, loop: o.loop }, { avoid: o.avoid, out: o.out })
  const res: OoRes = {
    R,
    trans: R.trans,
    segs: new Map(),
    dias: new Map(),
    cuts: new Map(),
    nr: R.nr,
    on: R.on,
    an: null,
  }
  // each route as board nodes (the engine's): the boxes it starts and ends at, any box it passes through, and the
  // units on the way that are not on the board (◇); then the segments between them, with the band(s) of the hop
  const seg = (
    a: string,
    b: string,
    rt: FrameRoute,
    same: boolean,
    h?: { L: import('../core/types').Link | null; Ls?: import('../core/types').Link[] }
  ) => {
    const key = a + '>' + b
    let s = res.segs.get(key)
    if (!s)
      res.segs.set(key, (s = { key, a, b, ms: new Map(), routes: [], same, shadow: true } as OoSeg))
    if (!s.routes.includes(rt)) s.routes.push(rt)
    if (h)
      for (const L of h.Ls && h.Ls.length ? h.Ls : [h.L!]) {
        s.ms.set(L.m, (s.ms.get(L.m) || 0) + L.count)
        s.shadow &&= L.shadow
      }
    return s
  }
  for (const rt of R.routes) {
    for (const nd of rt.nodes) {
      nd.box = !nd.id.startsWith('u:')
      if (!nd.ent) nd.ent = ooEntOf(nd.id)
    }
    if (rt.same) {
      seg(rt.s.id, rt.t.id, rt, true)
      continue
    }
    const st = rt.r!.steps
    for (let j = 1; j < rt.nodes.length; j++)
      seg(rt.nodes[j - 1].id, rt.nodes[j].id, rt, false, st[rt.nodes[j].idx[0]])
    for (const nd of rt.nodes)
      if (!nd.box) {
        const d: OoDia = res.dias.get(nd.id) || { id: nd.id, ent: nd.ent!, routes: [] }
        if (!d.routes.includes(rt)) d.routes.push(rt)
        res.dias.set(nd.id, d)
      }
  }
  // cut points: an entity on a route that every route between the same two entities needs (with the what-if's own
  // losses already taken out)
  for (const rt of R.routes) {
    if (rt.same) continue
    for (const nd of rt.nodes.slice(1, -1)) {
      const mine = new Set<Person>(
        nd.box
          ? (endpoint(nd.id) || { people: [] as Person[] }).people
          : nd.ent && nd.ent.kind === 'ent'
            ? nd.ent.people
            : []
      )
      if (rt.s.all.some((p) => mine.has(p)) || rt.t.all.some((p) => mine.has(p))) continue
      if (!reach(rt.s.ps, rt.t.ps, R.avoid, new Set([...R.drop, ...mine]))) {
        const c = res.cuts.get(nd.id) || []
        c.push(rt)
        res.cuts.set(nd.id, c)
      }
    }
  }
  setOoRes(res, sig)
  return res
}
/** what the frame means (OA-3's analysis): a stress test of every band, unit on the way and entity on the frame, the
 * people a route cannot do without, the findings, the threads from sensor to shooter and the verdict. Worked out once
 * per frame and what-if */
export function ooAnalysis(res: OoRes | null = OO_RES): OoAnalysis | null {
  if (!res) return null
  if (!res.an) {
    const R = res.R,
      stress = stressCandidates(R).map((c) => stressOne(R, c)),
      cuts = personCuts(R)
    res.an = {
      stress,
      cuts,
      findings: findings(R, stress, cuts),
      verdict: verdict(R, stress),
      threads: R.threads,
    }
  }
  return res.an
}
export const ooTouches = (rt: FrameRoute, id: string) =>
  rt.s.id === id || rt.t.id === id || rt.nodes.some((n) => n.id === id)
export const ooFocusOn = () => S.ooda.sel || S.ooda.dia
/** the bands a route uses, hop by hop, with repeats folded: "UHF → HF" */
export function ooBandSeq(rt: FrameRoute) {
  const out: string[] = []
  for (const st of rt.r!.steps.slice(1)) {
    const t = [...new Set((st.Ls && st.Ls.length ? st.Ls : [st.L!]).map((L) => mName(L.m)))].join(
      '/'
    )
    if (out[out.length - 1] !== t) out.push(t)
  }
  return out.join(' → ')
}
export const ooNrFor = (R: OoRes, tr: Transition): NoRoute[] =>
  R.nr.filter(
    (x) =>
      (x.dir === 'to' && x.k === tr.a && x.other === tr.b) ||
      (x.dir === 'from' && x.k === tr.b && x.other === tr.a)
  )
export const ooVia = (rt: FrameRoute) =>
  rt.nodes.slice(1, -1).map((n) => (n.ent ? n.ent.name : n.id))

/** the frame as text, to paste into a report */
export function ooText(R: OoRes | null = OO_RES) {
  const o = S.ooda,
    out: string[] = []
  out.push('DADR frame: ' + o.title)
  out.push(
    `${(FULL || M).name}${isSample ? ' (sample, fictional people and traffic)' : ''} · channels allowed: ${
      M.mediums
        .filter((_, i) => !o.avoid.has(i))
        .map((m) => m.name)
        .join(', ') || 'none'
    }${o.out.size ? ' · unavailable: ' + [...o.out].map(outName).join(', ') : ''}${o.loop ? ' · loop back drawn' : ''}`
  )
  const an = R && ooCount() ? ooAnalysis(R) : null
  if (an) out.push('', `Verdict: ${an.verdict.head}. ${an.verdict.sub}`)
  OO.forEach((s, k) => {
    out.push('', `${k + 1} ${s}`)
    if (!o.stages[k].length) out.push('- (empty)')
    for (const id of o.stages[k]) {
      const x = ooRef(id),
        h = !x && hiddenStop(id)
      out.push(
        '- ' +
          (x
            ? `${x.name} · ${ooSub(x)}${R && R.cuts.has(id) ? ' · cut point' : ''}`
            : `${h ? h.name : id} · not on the chart`)
      )
    }
  })
  if (R) {
    out.push('', 'How information gets from each stage to the next')
    for (const tr of R.trans) {
      out.push('', `${OO[tr.a]} → ${OO[tr.b]}`)
      const lines = tr.routes.map(
        (rt) =>
          `- ${rt.s.x.name} → ${rt.t.x.name}: ${rt.same ? 'one is inside the other' : `${plural(rt.r!.hops, 'hop')}, ${ooBandSeq(rt)}${rt.nodes.length > 2 ? ', via ' + ooVia(rt).join(', ') : ''}`}`
      )
      for (const x of ooNrFor(R, tr))
        lines.push(`- ${ooName(x.id)}: no route ${x.dir} ${OO[x.other]}`)
      out.push(...(lines.length ? lines : ['- nothing to connect yet']))
    }
    if (R.cuts.size) {
      out.push('', 'Cut points (every route of a pair needs it)')
      for (const [id, rts] of R.cuts)
        out.push(
          `- ${ooName(id)}: ${[...new Set(rts.map((rt) => rt.s.x.name + ' → ' + rt.t.x.name))].join('; ')}`
        )
    }
  }
  if (an && an.findings.length) {
    out.push('', 'Findings, most serious first')
    for (const f of an.findings) out.push(`- ${SEV_LBL[f.sev]}: ${f.title}. ${f.text}`)
  }
  return out.join('\n')
}
