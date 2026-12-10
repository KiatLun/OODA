/* The Gaps lens: the gaps (no route at all, on any channel, off-plan traffic included), then, folded away, what is
   connected but worth a look: off-plan links, units with no planned channel to their HQ, single points of failure,
   and the one change that closes the most. */
import type { ReactNode } from 'react'
import { act } from '../app/actions'
import { gapEndVis, gapEnds, gapItems, gapsDrawn } from '../app/gaps'
import { mName, mNames, refOf } from '../app/groups'
import { A, S, T } from '../app/state'
import { unitNm } from '../app/trace'
import { ownPlace } from '../app/tree'
import { andList, fmt, pctTxt, plural } from '../app/util'
import type { Entity, Ref } from '../core/types'
import type { GapCat, GapItem, TNode } from '../app/types'
import { Mk, joinNodes } from './bits'

/** one item of the lists: what it is, and the numbers that say how much it matters */
export function GapRow({ g }: { g: GapItem }) {
  if (g.kind === 'shadow') {
    const t = g.u === g.v ? 'Inside ' + g.u.name : g.u.name + ' ↔ ' + g.v.name
    return (
      <>
        <span className='t'>{t}</span>
        <span className='num'>{fmt(g.msgs)}</span>
        <span className='d'>
          <Mk m={g.m} /> {mName(g.m)} · {plural(g.people.size, 'person', 'people')} · not set up at{' '}
          {andList([...g.lacking].map((u) => u.name))}
        </span>
        <span className='d'>
          {g.forced ? (
            <span className='tag bad'>No planned channel in common</span>
          ) : g.u === g.v ? (
            <span className='tag'>Inside one unit</span>
          ) : (
            <span className='tag'>Could use {andList(g.common.map(mName))}</span>
          )}
        </span>
      </>
    )
  }
  if (g.kind === 'hq') {
    // the first line is the plan; the second is what the traffic does about it (a gap only if there is no route)
    const how = g.used.size ? (
      <>
        <span className='okt'>Reaches it anyway</span>, directly on{' '}
        {andList([...g.used.keys()].map(mName))}: off-plan, {plural(g.msgs, 'message')}
      </>
    ) : g.route ? (
      <>
        <span className='okt'>Reaches it anyway</span>, in {plural(g.route.hops, 'hop')}
        {g.via.length ? ` through ${andList(g.via.map(unitNm))}` : ''}
      </>
    ) : (
      <>
        <span className='warnt'>No route on record: it cannot reach its HQ.</span>
        {g.relay
          ? ` The plan would allow a relay through ${andList(g.relay.slice(1, -1).map((r) => unitNm(r.u)))}.`
          : ''}
      </>
    )
    return (
      <>
        <span className='t'>
          {g.u.name} ↔ {g.h.name}
        </span>
        <span className='d'>
          Planned: {mNames(g.u.avail!).join(', ') || 'nothing'} vs{' '}
          {mNames(g.h.avail!).join(', ') || 'nothing'}
        </span>
        <span className='d'>{how}</span>
      </>
    )
  }
  if (g.kind === 'cut') {
    return (
      <>
        <span className='t'>{g.p.name}</span>
        <span className='num warnt'>{fmt(g.lost.length)} cut off</span>
        <span className='d'>
          {(g.p.role ? g.p.role + ' · ' : '') + g.p.unit.name}. Without them{' '}
          {plural(g.lost.length, 'person', 'people')} in {andList(g.units.map((u) => u.name))} lose
          every route to the rest.
        </span>
      </>
    )
  }
  if (g.kind === 'gate')
    return (
      <>
        <span className='t'>{g.u.name}</span>
        <span className='d'>
          All outside contact goes through {g.p.name} ({plural(g.msgs, 'message')})
        </span>
      </>
    )
  if (g.kind === 'fix')
    return (
      <span className='t'>
        Add {mName(g.m)} to {g.u.name}
      </span>
    )
  if (g.kind === 'quiet') {
    return (
      <>
        <span className='t'>
          {plural(g.people.length, 'person', 'people')} with no recorded communication
        </span>
        <span className='d'>
          {andList(g.people.slice(0, 4).map((p) => p.name + ' (' + p.unit.name + ')'))}
          {g.people.length > 4 ? ' and others' : ''}: no traffic on record, so no route to anyone
          {g.hqs.length
            ? `, including ${g.people.length > 1 ? 'the HQs of their units' : 'the HQ of their unit'}`
            : ''}
          .
        </span>
      </>
    )
  }
  // a group that talks only among itself, and the HQs it cannot reach
  const hq = g.hqs.length
    ? `, including ${g.hqs.length > 1 ? 'their HQs' : g.units.length > 1 ? 'their HQ' : 'its HQ'}, ${andList(g.hqs.map((h) => h.name))}`
    : ''
  return (
    <>
      <span className='t'>{andList(g.units.map((u) => u.name))}: cut off</span>
      <span className='d'>
        {plural(g.people.length, 'person', 'people')} talk only among themselves: no route to anyone
        outside{hq}.
      </span>
    </>
  )
}

/* a gap's row names the two ends of each of its dotted lines as the ring shows them at this level, so each ▲ can be
   matched to the one at the other end: an end by its own name where it has a place of its own, else by the place that
   holds it ("Clinic Vans (Lee Chee Keong)"), and both ends in one place as a gap inside it. drawn: whether the ring
   shows its lines now (else it asks to be picked) */
function GapLinksRow({ g, drawn }: { g: GapItem; drawn: boolean }) {
  const ends = gapEnds(g)
  if (!ends.length || !T) return null
  const nmOf = (x: Ref, from: Ref) =>
    x.kind === 'person'
      ? x.name
      : from && from.kind === 'person' && from.unit === x
        ? 'the rest of ' + unitNm(x)
        : unitNm(x)
  const place = (v: TNode) =>
    v.ref.kind === 'rest'
      ? 'the rest of ' + unitNm(v.ref.unit)
      : v.ref.kind === 'person'
        ? v.ref.name
        : unitNm(v.ref)
  const dots = (
    <svg className='gdots' width='22' height='8' role='img' aria-label='no route to'>
      <line x1='2' y1='4' x2='20' y2='4' />
    </svg>
  )
  const end = (x: Ref, from: Ref, v: TNode): ReactNode =>
    v.ref === x ? (
      nmOf(x, from)
    ) : (
      <>
        {place(v)} <span className='gin'>({nmOf(x, from)})</span>
      </>
    )
  const pairs: ReactNode[] = ends.slice(0, 4).map(([a, b], i) => {
    const s = gapEndVis(a, b),
      t = gapEndVis(b, a)
    return s === t ? (
      <span className='gp' data-in={place(s)} key={i}>
        inside {place(s)}: <span className='ge'>{nmOf(a, b)}</span>
        {dots}
        <span className='ge'>{nmOf(b, a)}</span>
      </span>
    ) : (
      <span className='gp' key={i}>
        <span className='ge'>{end(a, b, s)}</span>
        {dots}
        <span className='ge'>{end(b, a, t)}</span>
      </span>
    )
  })
  if (ends.length > 4) pairs.push(plural(ends.length - 4, 'more line'))
  return (
    <span className='d gat'>
      <svg className='gtri' width='12' height='11' aria-hidden='true'>
        <path className='bdg' d='M6 .75l5.25 9.25H.75z' />
      </svg>
      {drawn ? 'On the ring' : 'Pick it to draw it'}: {joinNodes(pairs)}
    </span>
  )
}

const CATS: [Exclude<GapCat, 'gap' | 'fix'>, string][] = [
  ['shadow', 'off-plan links'],
  ['hq', 'units with no planned channel to their HQ'],
  ['spof', 'single points of failure'],
]
const DESC: Record<string, string> = {
  shadow:
    'Traffic on a channel one side’s unit is not set up for: personal phones, borrowed handsets or an out-of-date channel list. The units are connected; the link is not in the plan. Red tags mark pairs with no planned channel in common.',
  hq: 'Units that share no planned channel with the HQ they report to, but reach it anyway: off-plan, or through other units.',
  spof: 'People whose absence would cut others off, and units whose outside contact runs through one person. Everyone is connected today.',
}

export function GapsPanel() {
  const f = S.gaps.filter ? refOf(S.gaps.filter) : null,
    sel = S.gaps.sel
  // the one picked, when it is between two units, can be opened in Trace: can one reach the other, on which channels
  const gapPair = (g: GapItem): [Entity, Entity] | null =>
    g.kind === 'hq'
      ? [g.u, g.h]
      : g.kind === 'shadow' && g.u !== g.v
        ? [g.u, g.v]
        : g.kind === 'island' && g.hqs.length
          ? [g.units.find((u) => u.reports === g.hqs[0]) || g.units[0], g.hqs[0]]
          : null
  const drawnNow = gapsDrawn()
  const rows = (cat: GapCat, items: GapItem[]) =>
    items.map((g, i) => {
      const on = !!(sel && sel.cat === cat && sel.i === i),
        pr = on ? gapPair(g) : null
      const fold =
        cat === 'gap' &&
        gapEnds(g)
          .flat()
          .some((x) => !ownPlace(x))
      return (
        <li key={i}>
          <button
            type='button'
            data-act='gap'
            data-c={cat}
            data-i={i}
            aria-pressed={on}
            onClick={() => act.gap(cat, i)}
          >
            <GapRow g={g} />
            {cat === 'gap' && <GapLinksRow g={g} drawn={drawnNow.includes(g)} />}
          </button>
          {(fold || pr) && (
            <div className='ex gtr'>
              {fold && (
                <button
                  type='button'
                  data-act='gapopen'
                  data-i={i}
                  title='Opens the places that hold its ends, in every tab, until you change the Detail level'
                  onClick={() => act.gapopen(i)}
                >
                  Open the ring down to it
                </button>
              )}
              {pr && (
                <>
                  <button
                    type='button'
                    data-act='gaptrace'
                    data-a={pr[0].id}
                    data-b={pr[1].id}
                    onClick={() => act.gaptrace(pr[0].id, pr[1].id)}
                  >
                    Trace it
                  </button>
                  <span>
                    Can {unitNm(pr[0])} reach {unitNm(pr[1])}, and on which channels?
                  </span>
                </>
              )}
            </div>
          )}
        </li>
      )
    })
  const gaps = gapItems('gap'),
    all = A.gaps.length && drawnNow.length === gaps.length
  // connected, but worth a look: not gaps, so not counted, marked or drawn as gaps, and folded away until asked for
  const lists = {
    shadow: A.shadow as GapItem[],
    hq: A.vertical as GapItem[],
    spof: A.spof as GapItem[],
  }
  const extra = {
    shadow: `${pctTxt(A.total.shadow, A.total.msgs)} of traffic`,
    hq: 'they reach it anyway',
    spof: 'connected today',
  }
  const n = CATS.reduce((k, [c]) => k + lists[c].length, 0)
  const cat = CATS.some(([c]) => c === S.gaps.cat) ? (S.gaps.cat as keyof typeof lists) : 'shadow',
    label = CATS.find(([c]) => c === cat)![1]
  const catRows = rows(cat, gapItems(cat))
  return (
    <>
      <h2>Gaps</h2>
      <p className='sub'>
        A gap is where one part of the organisation cannot reach another at all: no route on record,
        on any channel, off-plan traffic included.{' '}
        {all
          ? 'The ring draws each one as a dotted red line between its two ends, with ▲ at both; where the Detail level puts both ends in one place, as a dotted loop on that place. Click a gap to pick it out.'
          : 'There are too many to draw at once: click a gap to draw it as a dotted red line between its two ends, with ▲ at both.'}{' '}
        Click a unit on the chart to list only its gaps. The coloured tracks round the ring show the
        channels each unit is set up for.
      </p>
      {f && (
        <div className='filt'>
          Showing gaps for <b>{f.name}</b>
          <button type='button' data-act='unfilter' onClick={act.unfilter}>
            Show all
          </button>
        </div>
      )}
      <ol className='rows'>
        {gaps.length ? (
          rows('gap', gaps)
        ) : (
          <li className='empty'>
            {f
              ? `No gaps: ${f.name} can reach the rest of the organisation.`
              : 'No gaps: every part of the organisation can reach every other.'}
          </li>
        )}
      </ol>
      <h3>Connected, but worth a look</h3>
      <p className='sub'>
        Not gaps: the units here can reach the rest of the organisation, but off the channel plan or
        through a single person.
      </p>
      {!S.gaps.more ? (
        n ? (
          <div className='ex'>
            <button type='button' data-act='gapmore' aria-expanded='false' onClick={act.gapmore}>
              Show the {plural(n, 'finding')}
            </button>
          </div>
        ) : (
          <p className='sub'>None found.</p>
        )
      ) : (
        <>
          <div className='ex'>
            <button type='button' data-act='gapmore' aria-expanded='true' onClick={act.gapmore}>
              Hide them
            </button>
          </div>
          <div className='tiles'>
            {CATS.map(([k, lab]) => (
              <button
                type='button'
                key={k}
                className='tile'
                data-act='cat'
                data-c={k}
                aria-pressed={cat === k}
                onClick={() => act.cat(k)}
              >
                <b>{fmt(lists[k].length)}</b>
                <span>
                  {lab} · {extra[k]}
                </span>
              </button>
            ))}
          </div>
          <h4 className='wh4'>{label.replace(/^./, (s) => s.toUpperCase())}</h4>
          <p className='sub'>{DESC[cat]}</p>
          <ol className='rows'>
            {catRows.length ? catRows : <li className='empty'>None found.</li>}
          </ol>
          <h4 className='wh4'>One change that closes the most</h4>
          <p className='sub'>
            Channel options ranked by units given a planned channel to their HQ, then off-plan
            traffic brought on-plan. Some may not be practical (cost, coverage, security or policy).
          </p>
          <ol className='rows'>
            {A.fixes.length ? (
              A.fixes.map((x, i) => (
                <li key={i}>
                  <button
                    type='button'
                    data-act='gap'
                    data-c='fix'
                    data-i={i}
                    aria-pressed={!!(sel && sel.cat === 'fix' && sel.i === i)}
                    onClick={() => act.gap('fix', i)}
                  >
                    <span className='t'>
                      Add {mName(x.m)} to {x.u.name}
                    </span>
                    <span className='d'>
                      {[
                        x.hq
                          ? `gives ${plural(x.hq, 'unit')} a planned channel to ${x.hq === 1 ? 'its' : 'their'} HQ`
                          : '',
                        x.msgs ? `brings ${plural(x.msgs, 'off-plan message')} on-plan` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </button>
                </li>
              ))
            ) : (
              <li className='empty'>Nothing to suggest.</li>
            )}
          </ol>
        </>
      )}
    </>
  )
}
