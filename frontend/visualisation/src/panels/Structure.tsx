/* The Structure tab's panel, and the Frame tab's Structure frame. In the Structure tab, with nothing picked: the
   organisation's levels, its widest spans of control and the formations with no HQ of their own. The Structure
   frame: its title and buttons, a search box that puts entities and people on it, what is on it, and how to read it.
   In both, with an entity or a person picked: where it sits, the line of HQs it reports to up to the top, what
   reports to it (or who is in it), and its planned channels. Every row picks what it names on the chart. */
import type { ReactNode } from 'react'
import { act } from '../app/actions'
import { crumbs, hqOf, refOf, reportsTo } from '../app/groups'
import { GN, LEVELS, M, S, T } from '../app/state'
import { ORG, onlyRefs, orgText } from '../app/structure'
import { availText } from '../app/tips'
import { ownPlace } from '../app/tree'
import { fmt, plural, typeName } from '../app/util'
import { cap } from '../core/model'
import type { Entity, Person, Ref } from '../core/types'
import { OrgMark, kindOf } from '../structure/Chart'
import { Combo } from '../ui/Combo'
import { CopyBtn, FrameTitle, Mk } from './bits'

/** a row that picks an entity or a person on the chart */
function Pick({ x, children }: { x: Ref; children: ReactNode }) {
  return (
    <li>
      <button
        type='button'
        data-act='org-sel'
        data-id={x.id}
        aria-pressed={S.sel === x.id}
        onClick={() => act.orgSel(x.id)}
      >
        {children}
      </button>
    </li>
  )
}
/** a name in a sentence that picks what it names */
const PickLink = ({ x }: { x: Ref }) => (
  <button
    type='button'
    className='lnk'
    data-act='org-sel'
    data-id={x.id}
    onClick={() => act.orgSel(x.id)}
  >
    {x.name}
  </button>
)

const isHq = (e: Entity) => e.type === 'hq' && !!e.isUnit
/** an entity in a few words: its type, its units, its people */
const about = (e: Entity) =>
  e.id === '__root'
    ? `${plural(e.units.length, 'unit')} · ${plural(e.nPeople, 'person', 'people')}`
    : e.isUnit
      ? `${typeName(e)} · ${plural(e.nPeople, 'person', 'people')}`
      : `${typeName(e)} · ${plural(e.units.length, 'unit')} · ${plural(e.nPeople, 'person', 'people')}`
/** the HQs above x, nearest first: the line it reports along, up to the top */
const lineOf = (x: Ref) => {
  const out: Entity[] = []
  for (let h = reportsTo(x); h; h = reportsTo(h)) out.push(h)
  return out
}
/** what a depth of the organisation is called: the top, the services, a Detail level, or units */
function levelName(d: number, at: Entity[]) {
  if (d === 0) return 'Top'
  if (M.groups.length && d === M.goff) return cap(GN.many)
  const l = LEVELS.find((x) => x.k === d - M.goff)
  return l ? l.name : at.every((e) => e.isUnit) ? 'Units' : `Level ${d}`
}

/** the HQs a line goes through, each picking itself */
function Line({ line }: { line: Entity[] }) {
  return (
    <ol className='rows oline'>
      {line.map((h) => (
        <Pick x={h} key={h.id}>
          <span className='t'>{h.name}</span>
          <span className='d'>{h.parent ? 'HQ of ' + h.parent.name : 'HQ'}</span>
        </Pick>
      ))}
    </ol>
  )
}
/** the channels a unit or a person is set up for */
const Prov = ({ set }: { set: Set<number> }) => (
  <div className='prov'>
    {M.mediums.map((m, i) =>
      set.has(i) ? (
        <span key={i}>
          <Mk m={i} />
          {m.name}
        </span>
      ) : (
        <span key={i} className='no'>
          {m.name}
        </span>
      )
    )}
  </div>
)

/* ---------- nothing picked: the organisation's shape ---------- */
function Overview() {
  const ents = [...M.ents.values()].filter((e) => e.id !== '__root'),
    forms = ents.filter((e) => !e.isUnit)
  const deepest = ents.reduce((d, e) => Math.max(d, e.depth), 0)
  const rows: { d: number; name: string; f: number; u: number }[] = []
  for (let d = 0; d <= deepest; d++) {
    const at = ents.filter((e) => e.depth === d)
    if (at.length)
      rows.push({
        d,
        name: levelName(d, at),
        f: at.filter((e) => !e.isUnit).length,
        u: at.filter((e) => e.isUnit).length,
      })
  }
  const spans = forms
    .map((f) => ({ f, n: f.kids.filter((k) => !isHq(k)).length }))
    .sort((a, b) => b.n - a.n || a.f.name.localeCompare(b.f.name))
    .slice(0, 5)
  const noHq = forms.filter((f) => !hqOf(f))
  return (
    <>
      <h2>The reporting structure</h2>
      <p className='lede'>
        {M.name}: {plural(forms.length, 'formation')} and {plural(M.units.length, 'unit')} on{' '}
        {plural(rows.length, 'level')}, with {plural(M.people.size, 'person', 'people')}.
      </p>
      <p className='sub'>
        How to read it: each box is an entity, under the formation it is in, and the lines are the
        reporting lines. A formation&apos;s HQ (a square) heads the units in it: they report to it,
        and it reports to the HQ one level up. Click a box for its reporting line; − folds a
        formation and + opens it again. The Detail level and the {GN.many} chosen decide what the
        chart shows, as they decide the ring. To draw only part of it, build a Structure frame in
        the Frame tab.
      </p>
      <h3>Levels</h3>
      <table className='olv'>
        <thead>
          <tr>
            <th>Level</th>
            <th className='num'>Formations</th>
            <th className='num'>Units</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.d}>
              <td>{r.name}</td>
              <td className='num'>{fmt(r.f)}</td>
              <td className='num'>{fmt(r.u)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {spans.length > 0 && (
        <>
          <h3>Widest spans of control</h3>
          <p className='sub'>The formations with the most entities directly under their HQ.</p>
          <ol className='rows'>
            {spans.map(({ f, n }) => {
              const h = hqOf(f)
              return (
                <Pick x={f} key={f.id}>
                  <span className='t'>{f.name}</span>
                  <span className='num'>{fmt(n)}</span>
                  <span className='d'>
                    {typeName(f) + (h ? ' · HQ: ' + h.name : ' · no HQ of its own')}
                  </span>
                </Pick>
              )
            })}
          </ol>
        </>
      )}
      {forms.length > 0 && (
        <>
          <h3>Without an HQ of their own</h3>
          {noHq.length ? (
            <>
              <p className='sub'>What is in them reports to the nearest HQ above.</p>
              <ol className='rows'>
                {noHq.slice(0, 8).map((f) => {
                  const up = reportsTo(f)
                  return (
                    <Pick x={f} key={f.id}>
                      <span className='t'>{f.name}</span>
                      <span className='d'>{up ? 'Reports to ' + up.name : 'No HQ above it'}</span>
                    </Pick>
                  )
                })}
              </ol>
              {noHq.length > 8 && <p className='sub'>And {fmt(noHq.length - 8)} more.</p>}
            </>
          ) : (
            <p className='sub'>Every formation has an HQ of its own.</p>
          )}
        </>
      )}
    </>
  )
}

/* ---------- an entity picked ---------- */
function EntityCard({ e }: { e: Entity }) {
  const line = lineOf(e),
    hq = e.isUnit ? null : hqOf(e),
    heads = isHq(e) ? e.parent : null
  // what reports to it: the rest of the formation an HQ heads; what is in a formation, apart from its HQ
  const under = heads ? heads.kids.filter((k) => k !== e) : e.kids.filter((k) => k !== hq)
  const people = e.people.filter((p) => !p.virtual)
  // its − and + on the chart: on the Structure frame, whether everything in it is shown there
  const only = ORG.only,
    opened = only ? S.org.open.has(e.id) : !!T.vis.get(e.id)?.kids,
    canOpen =
      (only || e !== M.root) &&
      (e.kids.length > 0 || e.people.length > 0) &&
      (!only || ORG.ids.has(e.id))
  return (
    <>
      <div className='crumbs'>{crumbs(e)}</div>
      <h2>{e.name}</h2>
      <p className='sub'>{about(e)}</p>
      {heads && (
        <p>
          The HQ of <PickLink x={heads} />: what is in it reports here.
        </p>
      )}
      <h3>Reports to</h3>
      {line.length ? (
        <>
          <p className='sub'>
            {heads ? 'The HQ one level up' : 'Its HQ'}, then each HQ above, up to the top.
          </p>
          <Line line={line} />
        </>
      ) : (
        <p className='sub'>
          {e === M.root ? 'Nothing: it is the top of the organisation.' : 'No HQ above it.'}
        </p>
      )}
      {!e.isUnit && (
        <>
          <h3>Its HQ</h3>
          {hq ? (
            <ol className='rows'>
              <Pick x={hq}>
                <span className='t'>{hq.name}</span>
                <span className='d'>{about(hq)}</span>
              </Pick>
            </ol>
          ) : (
            <p className='sub'>
              None of its own:{' '}
              {line.length ? (
                <>
                  what is in it reports to <PickLink x={line[0]} />.
                </>
              ) : (
                'and no HQ above it.'
              )}
            </p>
          )}
        </>
      )}
      {under.length > 0 && (
        <>
          <h3>{heads ? 'Reporting to it' : 'Directly under it'}</h3>
          <ol className='rows'>
            {under.slice(0, 40).map((k) => (
              <Pick x={k} key={k.id}>
                <span className='t'>{k.name}</span>
                <span className='num'>{fmt(k.nPeople)}</span>
                <span className='d'>
                  {about(k)}
                  {!k.isUnit && !hqOf(k) ? ' · no HQ of its own' : ''}
                </span>
              </Pick>
            ))}
          </ol>
          {under.length > 40 && <p className='sub'>And {fmt(under.length - 40)} more.</p>}
        </>
      )}
      {e.isUnit && (
        <>
          <h3>People</h3>
          {people.length ? (
            <ol className='rows'>
              {people.slice(0, 30).map((p) => (
                <Pick x={p} key={p.id}>
                  <span className='t'>{p.name}</span>
                  <span className='d'>{p.role || 'Person'}</span>
                </Pick>
              ))}
            </ol>
          ) : (
            <p className='sub'>Nobody on record.</p>
          )}
          {people.length > 30 && (
            <p className='sub'>
              And {plural(people.length - 30, 'other')}: open it to see them all.
            </p>
          )}
        </>
      )}
      <h3>Planned channels</h3>
      {e.isUnit ? <Prov set={e.avail!} /> : <p className='sub'>{availText(e)}</p>}
      <Acts x={e}>
        {canOpen && (
          <button
            type='button'
            data-act={(only ? 'org-' : '') + (opened ? 'fold' : 'open')}
            data-id={e.id}
            onClick={() =>
              only
                ? (opened ? act.orgFold : act.orgOpen)(e.id)
                : opened
                  ? act.fold(e.id)
                  : act.open(e.id)
            }
          >
            {opened
              ? only
                ? 'Hide the rest of what is in it'
                : 'Fold it'
              : e.isUnit
                ? 'Show its people'
                : only
                  ? 'Show everything in it'
                  : 'Open it'}
          </button>
        )}
      </Acts>
    </>
  )
}

/* ---------- a person picked ---------- */
function PersonCard({ p }: { p: Person }) {
  const line = lineOf(p)
  return (
    <>
      <div className='crumbs'>{crumbs(p)}</div>
      <h2>{p.name}</h2>
      <p className='sub'>
        {p.role || 'Person'} in <PickLink x={p.unit} />
      </p>
      <h3>{isHq(p.unit) ? 'Their HQ reports to' : 'Their unit reports to'}</h3>
      {line.length ? <Line line={line} /> : <p className='sub'>No HQ above it.</p>}
      <h3>Planned channels</h3>
      <Prov set={p.avail} />
      <Acts x={p} />
    </>
  )
}

/** what to do with the pick: show it on the chart (on the Structure frame: put it on the frame, or take it off), see
 * its traffic, go back */
function Acts({ x, children }: { x: Ref; children?: ReactNode }) {
  const frame = ORG.only,
    them = x.kind === 'person' ? 'them' : 'it'
  return (
    <div className='acts'>
      {frame ? (
        ORG.picks.has(x.id) ? (
          <button
            type='button'
            data-act='org-drop'
            data-id={x.id}
            onClick={() => act.orgDrop(x.id)}
          >
            Take {them} off the frame
          </button>
        ) : (
          <button type='button' data-act='org-add' data-id={x.id} onClick={() => act.orgAdd(x.id)}>
            Put {them} on the frame
          </button>
        )
      ) : (
        !ownPlace(x) && (
          <button
            type='button'
            data-act='opento'
            data-id={x.id}
            title='Opens the formations that hold it, in every tab, until you change the Detail level'
            onClick={() => act.opento(x.id)}
          >
            Show it on the chart
          </button>
        )
      )}
      {children}
      <button type='button' data-act='sel' data-id={x.id} onClick={() => act.sel(x.id)}>
        {x.kind === 'person' ? 'Their traffic in Explore' : 'Its traffic in Explore'}
      </button>
      <button type='button' data-act='clearsel' onClick={act.clearsel}>
        {frame ? 'Back to the frame' : 'Back to overview'}
      </button>
    </div>
  )
}

/** the pick's card */
const Card = ({ x }: { x: Ref }) =>
  x.kind === 'person' ? <PersonCard p={x} /> : x.kind === 'ent' ? <EntityCard e={x} /> : null

/** the Structure tab: the organisation's shape, or the pick's card */
export function StructurePanel() {
  const x = refOf(S.sel)
  return !x ? <Overview /> : <Card x={x} />
}

/* ---------- the Frame tab's Structure frame ---------- */
/** the Structure frame: its title, Copy as text and New frame; a search box that puts an entity or a person on it;
 * what is on it, each a chip that picks it on the chart, with × to take it off; how to build and read it; and the
 * pick's card */
export function OrgFramePanel() {
  const picks = onlyRefs(),
    one = picks.length === 1,
    x = refOf(S.sel)
  return (
    <div className='oframe'>
      <div className='oo-top'>
        <FrameTitle id='of-title' title={S.org.title} onTitle={act.orgTitle} />
        <div className='oo-btns'>
          <CopyBtn name='of-copy' copy={act.orgCopy} />
          <button type='button' data-act='of-new' onClick={act.orgNew}>
            New frame
          </button>
        </div>
      </div>
      <section className='oonly' aria-label='What is on the frame'>
        <Combo
          id='orgq'
          label='Put an entity or a person on the frame'
          placeholder='Find an entity or a person'
          onChoose={act.orgAdd}
        />
        {picks.length > 0 && (
          <ul className='opicks' aria-label='On the frame'>
            {picks.map((p) => (
              <li key={p.id} className='chip'>
                <button
                  type='button'
                  className='opk'
                  data-act='org-sel'
                  data-id={p.id}
                  aria-pressed={S.sel === p.id}
                  onClick={() => act.orgSel(p.id)}
                >
                  <OrgMark k={kindOf(p)} />
                  {p.name}
                </button>
                <button
                  type='button'
                  className='opx'
                  data-act='org-drop'
                  data-id={p.id}
                  aria-label={`Take ${p.name} off the frame`}
                  title='Take it off the frame'
                  onClick={() => act.orgDrop(p.id)}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className='sub'>
          {picks.length
            ? `The chart shows ${one ? 'it' : 'these'} under the formations above ${one ? 'it' : 'them'}, up to the top, and nothing else. + on a box shows everything in it.`
            : 'Find entities or people above to put them on the frame. The chart shows each under the formations above it, up to the top, and nothing else.'}
        </p>
        <details className='howto'>
          <summary>How to build and read the frame</summary>
          <p>
            Search above to put an entity or a person on the frame, or pick a box and use its card.
            The chart shows each one under the formations above it, up to the top: the line it
            reports along. A formation over two of them is drawn once. Click a box for its reporting
            line; + on a box shows everything in it, and − hides that again. The frame is worked out
            on the whole organisation: the Detail level and the {cap(GN.many)} filter are for the
            other tabs. Copy as text gives the chart as an indented list, for a report.
          </p>
        </details>
      </section>
      {x && <Card x={x} />}
      {S.org.text && (
        <>
          <h3>Text of this frame</h3>
          <p className='sub'>Copying is blocked here; select the text and copy it yourself.</p>
          <textarea
            className='oo-text of-text'
            readOnly
            rows={12}
            aria-label='Text of this frame'
            value={orgText()}
          />
        </>
      )}
    </div>
  )
}
