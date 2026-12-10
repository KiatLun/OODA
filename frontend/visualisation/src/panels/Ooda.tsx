/* The Frame tab's DADR frame: the frame's title and buttons, what the frame means (the verdict), the channels and
   units the what-if takes away, the board, and under it the findings, the stress test, the detector-to-responder
   threads and the routes, as OA-4 showed them. The buttons keep OA-4's data-act names. */
import { act, toggleMax } from '../app/actions'
import { OO, SEV_LBL } from '../app/consts'
import { mName } from '../app/groups'
import {
  computeOoda,
  ooAnalysis,
  ooBandSeq,
  ooCount,
  ooExamples,
  ooFocusOn,
  ooName,
  ooNrFor,
  ooText,
  ooTouches,
  ooVia,
} from '../app/ooda'
import { M, S } from '../app/state'
import { outName } from '../app/trace'
import { andList, fitText, plural } from '../app/util'
import type { Frame, ThreadCell } from '../core/engine'
import type { OoAnalysis, OodaTab, OoRes } from '../app/types'
import { Board } from '../board/Board'
import { CopyBtn, FrameTitle, Mk } from './bits'

function Verdict({ an }: { an: OoAnalysis }) {
  const v = an.verdict,
    T = an.threads
  const hops =
    T && T.ok ? `${T.min === T.max ? T.min : T.min + '–' + T.max} hops` : T ? 'none' : '—'
  const tiles: [string, string, boolean, string][] = [
    ['Connected', `${v.connected} of ${v.total}`, v.connected < v.total, 'entities on the frame'],
    [
      'Detector → responder',
      hops,
      !!T && T.ok < T.n,
      T ? `${T.ok} of ${T.n} threads complete` : 'needs all four stages',
    ],
    [
      'Single points of failure',
      v.spof == null ? '—' : String(v.spof),
      (v.spof || 0) > 0,
      'units on the way',
    ],
    [
      "Channels it can't lose",
      v.hardBands && v.hardBands.length ? andList(v.hardBands) : 'none',
      !!(v.hardBands && v.hardBands.length),
      '',
    ],
  ]
  const icon = { ok: '✓', fragile: '!', broken: '✕', incomplete: '…' }[v.status]
  return (
    <div className={'ov ov-' + v.status} role='status'>
      <div className='ovh'>
        <span className='ovi' aria-hidden='true'>
          {icon}
        </span>
        <b>{v.head}</b>
      </div>
      <p className='sub'>{v.sub}</p>
      <div className='ovt'>
        {tiles.map(([l, val, bad, s]) => (
          <div key={l} className={'ovtile' + (bad ? ' bad' : '')}>
            <span>{l}</span>
            <b>{val}</b>
            {s && <em>{s}</em>}
          </div>
        ))}
      </div>
    </div>
  )
}

function Findings({ an }: { an: OoAnalysis }) {
  const fs = an.findings
  if (!fs.length) return <p className='sub'>Nothing to report.</p>
  return (
    <ol className='fds'>
      {fs.map((f, i) => {
        const w = f.what,
          hl = f.hl || {},
          focus = (hl.cards && hl.cards[0]) || (hl.units && hl.units[0] ? 'u:' + hl.units[0] : null)
        return (
          <li key={i} className={'fd sev-' + f.sev}>
            <div className='fdh'>
              <span className='sevl'>{SEV_LBL[f.sev]}</span>
              <b>{f.title}</b>
            </div>
            <p>{f.text}</p>
            {f.fixes && f.fixes.length > 0 && (
              <ul className='fdx'>
                {f.fixes.map((x, j) => (
                  <li key={j}>{x.text}</li>
                ))}
              </ul>
            )}
            {(w || focus) && (
              <div className='fda'>
                {w && (
                  <button
                    type='button'
                    className='pk sm'
                    data-act='oo-try'
                    data-i={i}
                    onClick={() => act.ooTry(i)}
                  >
                    {w.out != null ? 'Try without it' : 'Try without ' + mName(w.avoid!)}
                  </button>
                )}
                {focus && (
                  <button
                    type='button'
                    className='lnk'
                    data-act='oo-show'
                    data-id={focus}
                    onClick={() => act.ooShow(focus)}
                  >
                    Show on the board
                  </button>
                )}
              </div>
            )}
          </li>
        )
      })}
    </ol>
  )
}

function Stress({ an, R }: { an: OoAnalysis; R: Frame }) {
  const trs = R.trans,
    rows = an.stress.slice().sort((a, b) => b.score - a.score)
  if (!rows.length) return <p className='sub'>Nothing to test yet.</p>
  const cell = (d: (typeof rows)[number], tr: (typeof trs)[number]) => {
    const p = d.per.get(tr.ti)
    if (!tr.ready)
      return (
        <td key={tr.ti} className='na'>
          ·
        </td>
      )
    if (!p) return <td key={tr.ti}>—</td>
    if (p.broken.length)
      return (
        <td key={tr.ti} className='bad' title={`${plural(p.broken.length, 'route')} lost`}>
          ✕ {p.broken.length}
        </td>
      )
    if (p.maxPlus)
      return (
        <td
          key={tr.ti}
          className='slow'
          title={`the worst route takes ${plural(p.maxPlus, 'more hop')}`}
        >
          +{p.maxPlus}
        </td>
      )
    return <td key={tr.ti}>—</td>
  }
  return (
    <>
      <p className='sub'>
        Each row takes one thing away and runs the frame again. ✕ how many routes are lost, + how
        many hops the worst route gains, — nothing changes. Try puts it in the what-if.
      </p>
      <div className='tblw'>
        <table className='stab'>
          <thead>
            <tr>
              <th>What if we lose…</th>
              {trs.map((tr) => (
                <th key={tr.ti} title={`${OO[tr.a]} → ${OO[tr.b]}`}>
                  {tr.a + 1}→{tr.b + 1}
                </th>
              ))}
              <th title='Detection-to-response threads still complete'>Threads</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => (
              <tr key={d.c.key}>
                <th scope='row'>{d.c.label.replace(/^Lose /, '')}</th>
                {trs.map((tr) => cell(d, tr))}
                <td className={d.threadsOk < d.threadsBase ? 'bad' : ''}>
                  {d.threadsBase ? `${d.threadsOk}/${d.threadsBase}` : '—'}
                </td>
                <td>
                  <button
                    type='button'
                    className='pk sm'
                    data-act='oo-stry'
                    data-k={d.c.key}
                    onClick={() => act.ooStry(d.c.key)}
                  >
                    Try
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

function Threads({ an, R }: { an: OoAnalysis; R: Frame }) {
  const T = an.threads
  if (!T)
    return (
      <p className='sub'>
        Put something in all four stages to follow each detector&apos;s report through Assess and
        Decide to each responder.
      </p>
    )
  const acts = R.ends[3]
  const why = (c: ThreadCell) =>
    typeof c.at === 'number' ? `breaks between ${OO[c.at]} and ${OO[c.at + 1]}` : 'unavailable'
  return (
    <>
      <p className='sub'>
        Each cell follows one detector&apos;s report through Assess and Decide to one responder: the
        hops it takes in all, or ✕ where it breaks. {T.ok} of {T.n} complete
        {T.ok ? `, ${T.min === T.max ? T.min : T.min + '–' + T.max} hops` : ''}.
      </p>
      <div className='tblw'>
        <table className='stab thr'>
          <thead>
            <tr>
              <th>Detect ↓ · Respond →</th>
              {acts.map((a) => (
                <th key={a.id} title={a.x.name}>
                  {fitText(('short' in a.x && a.x.short) || a.x.name, 96, 12)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {T.rows.map((r) => (
              <tr key={r.o.id}>
                <th scope='row' title={r.o.x.name}>
                  {fitText(('short' in r.o.x && r.o.x.short) || r.o.x.name, 150, 12)}
                </th>
                {r.cells.map((c, j) =>
                  c.ok ? (
                    <td
                      key={j}
                      title={`${r.o.x.name} → ${c.a.x.name}: ${plural(c.hops || 0, 'hop')}`}
                    >
                      {c.hops}
                    </td>
                  ) : (
                    <td key={j} className='bad' title={why(c)}>
                      ✕
                    </td>
                  )
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

/** the routes of the frame, stage to stage: each can be picked (it lights on the board) or opened in Trace */
function Routes({ R }: { R: OoRes }) {
  const sel = ooFocusOn(),
    o = S.ooda
  const cuts = [...R.cuts]
  return (
    <>
      <h3>Routes in this frame</h3>
      {R.trans.map((tr) => {
        const nr = ooNrFor(R, tr),
          empty = !tr.routes.length && !nr.length
        return (
          <div key={tr.ti}>
            <h4>
              {tr.a + 1} {OO[tr.a]} → {tr.b + 1} {OO[tr.b]}
            </h4>
            {empty ? (
              <p className='empty'>
                {!o.stages[tr.a].length || !o.stages[tr.b].length
                  ? 'Put something in both stages to see a route.'
                  : 'Nothing to connect.'}
              </p>
            ) : (
              <ol className='rows'>
                {tr.routes.map((rt) => (
                  <li key={rt.key} className='orow'>
                    <button
                      type='button'
                      data-act='oo-selr'
                      data-id={rt.s.id}
                      aria-pressed={!!sel && ooTouches(rt, sel)}
                      onClick={() => act.ooSel(rt.s.id)}
                    >
                      <span className='t'>
                        {rt.s.x.name} → {rt.t.x.name}
                      </span>
                      <span className='num'>{rt.same ? 'inside' : plural(rt.r!.hops, 'hop')}</span>
                      <span className='d'>
                        {rt.same
                          ? 'One is inside the other, so the information is already there.'
                          : ooBandSeq(rt) +
                            (rt.nodes.length > 2 ? ' · via ' + ooVia(rt).join(', ') : ' · direct')}
                      </span>
                    </button>
                    {!rt.same && (
                      <button
                        type='button'
                        className='pk sm'
                        data-act='oo-trace'
                        data-a={rt.s.id}
                        data-b={rt.t.id}
                        onClick={() => act.ooTrace(rt.s.id, rt.t.id)}
                        title={`Open ${rt.s.x.name} → ${rt.t.x.name} in Trace: its alternatives, and what would cut it, force it onto one channel or protect it`}
                      >
                        Trace
                      </button>
                    )}
                  </li>
                ))}
                {nr.map((x) => (
                  <li key={x.id + x.dir}>
                    <button
                      type='button'
                      data-act='oo-selr'
                      data-id={x.id}
                      onClick={() => act.ooSel(x.id)}
                    >
                      <span className='t warnt'>{ooName(x.id)}</span>
                      <span className='num warnt'>no route</span>
                      <span className='d'>
                        No chain of links {x.dir === 'to' ? 'to anyone in ' : 'from anyone in '}
                        {OO[x.other]}
                        {o.avoid.size ? ' on the channels allowed' : ''}.
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </div>
        )
      })}
      {cuts.length > 0 && (
        <>
          <h3>What the frame depends on</h3>
          <ol className='rows'>
            {cuts.map(([id, rts]) => {
              const dia = id.startsWith('u:')
              return (
                <li key={id}>
                  <button
                    type='button'
                    data-act={dia ? 'oo-dia' : 'oo-selr'}
                    data-id={id}
                    onClick={() => (dia ? act.ooDia(id) : act.ooSel(id))}
                  >
                    <span className='t'>{ooName(id)}</span>
                    <span className='num warnt'>cut point</span>
                    <span className='d'>
                      Every route of{' '}
                      {[...new Set(rts.map((rt) => rt.s.x.name + ' → ' + rt.t.x.name))].join('; ')}{' '}
                      goes through it.
                    </span>
                  </button>
                </li>
              )
            })}
          </ol>
        </>
      )}
    </>
  )
}

/** the channels the board's routes use, and what its marks mean */
function BoardLegend({ R }: { R: OoRes | null }) {
  const used = new Set<number>()
  if (R) for (const sg of R.segs.values()) for (const m of sg.ms.keys()) used.add(m)
  return (
    <div className='oo-legend'>
      {M.mediums.map(
        (m, i) =>
          used.has(i) && (
            <span key={i} className='oo-lk'>
              <svg width='22' height='8' aria-hidden='true'>
                <path
                  d='M1 4h20'
                  className={'m' + i}
                  style={{ stroke: 'var(--mc)' }}
                  strokeWidth='2.4'
                  strokeLinecap='round'
                />
              </svg>
              {m.name}
            </span>
          )
      )}
      <span className='oo-lk'>
        <svg width='14' height='14' aria-hidden='true'>
          <path
            d='M7 1.5 12.5 7 7 12.5 1.5 7Z'
            fill='var(--panel)'
            stroke='var(--ink)'
            strokeWidth='1.5'
          />
        </svg>
        on the way, not on the board (click for details)
      </span>
      <span className='oo-lk'>
        <span className='oo-cutk' aria-hidden='true' />
        cut point: every route of a pair needs it
      </span>
      <span className='oo-lk'>
        <svg width='26' height='10' aria-hidden='true'>
          <path d='M1 5h17' stroke='var(--alarm)' strokeWidth='2' strokeDasharray='3 3' />
          <path d='M21 1v8' stroke='var(--alarm)' strokeWidth='2' />
        </svg>
        no route to or from the next stage
      </span>
      <span className='oo-lk'>
        <svg width='22' height='10' aria-hidden='true'>
          <path d='M1 5h14' stroke='var(--ink2)' strokeWidth='2' />
          <path d='M14 1l6 4-6 4z' fill='var(--ink2)' />
        </svg>
        arrow: where the information goes
      </span>
    </div>
  )
}

const MaxIcon = ({ wide }: { wide: boolean }) => (
  <svg viewBox='0 0 16 16' width='14' height='14' aria-hidden='true'>
    <path
      d={wide ? 'M6 2v4H2M14 6h-4V2M10 14v-4h4M2 10h4v4' : 'M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4'}
      fill='none'
      stroke='currentColor'
      strokeWidth='1.6'
      strokeLinecap='round'
      strokeLinejoin='round'
    />
  </svg>
)
export { MaxIcon }

export function OodaPanel() {
  const o = S.ooda,
    R = computeOoda(),
    an = ooCount() ? ooAnalysis(R) : null,
    exs = ooExamples()
  const nf = an ? an.findings.filter((f) => f.sev !== 'good' && f.sev !== 'info').length : 0
  const tabs: [OodaTab, React.ReactNode][] = [
    [
      'findings',
      <>
        Findings
        {nf > 0 && (
          <>
            {' '}
            <span className='n'>{nf}</span>
          </>
        )}
      </>,
    ],
    ['stress', 'Stress test'],
    ['threads', 'Detector → responder'],
    ['routes', 'Routes'],
  ]
  const wide = S.max === 'panel'
  const body =
    o.tab === 'routes' ? (
      R && ooCount() ? (
        <Routes R={R} />
      ) : (
        <p className='sub'>Put entities on the frame to see the routes.</p>
      )
    ) : !an ? (
      <p className='sub'>Put entities on the frame to see what it means.</p>
    ) : o.tab === 'stress' ? (
      <Stress an={an} R={R.R} />
    ) : o.tab === 'threads' ? (
      <Threads an={an} R={R.R} />
    ) : (
      <Findings an={an} />
    )
  return (
    <div className='ooda'>
      <div className='oo-top'>
        <FrameTitle id='oo-title' title={o.title} onTitle={act.ooTitle} />
        <div className='oo-btns'>
          {exs.length === 1 ? (
            <button type='button' data-act='oo-example' data-k='0' onClick={() => act.ooExample(0)}>
              Load the example
            </button>
          ) : (
            exs.map((x, k) => (
              <button
                type='button'
                key={k}
                data-act='oo-example'
                data-k={k}
                title={'Load the example: ' + (x.title || '')}
                onClick={() => act.ooExample(k)}
              >
                {x.short || x.title || 'Example ' + (k + 1)}
              </button>
            ))
          )}
          <CopyBtn name='oo-copy' copy={act.ooCopy} />
          <button type='button' data-act='oo-new' onClick={act.ooNew}>
            New frame
          </button>
          <button
            type='button'
            className='maxb'
            data-act='max-panel'
            aria-pressed={wide}
            onClick={() => toggleMax('panel')}
            title={
              wide
                ? 'Back to the ring and the frame side by side'
                : 'Give the frame the whole width (Esc to come back)'
            }
          >
            <MaxIcon wide={wide} />
            <span>{wide ? 'Back to the split' : 'Full width'}</span>
          </button>
        </div>
      </div>
      {an && <Verdict an={an} />}
      <details className='howto'>
        <summary>How to build and read the frame</summary>
        <p>
          Search in a stage to add to it. The frame holds only what you put on it, worked out on the
          whole organisation: the Detail level and the Services filter are for the other tabs. Drag
          a box to another stage (keys 1 to 4 move a selected box; 0 takes it off the board). The
          board draws the route from each stage to the next over the links on record; ◇ marks a unit
          on the way that is not on the board. The ring shows the same frame: each entity with its
          stage number, each unit on the way with its ◇.
        </p>
      </details>
      <div className='oo-opts'>
        <label>
          <input
            type='checkbox'
            id='oo-loop'
            checked={o.loop}
            onChange={(ev) => act.ooLoop(ev.target.checked)}
          />
          Draw the loop back too (Respond → Detect)
        </label>
        <span
          className='allow'
          role='group'
          aria-label='Channels the routes may use: what if we lose one'
        >
          {M.mediums.map((m, i) => (
            <button
              type='button'
              key={i}
              className={'chip m' + i}
              data-act='oo-allow'
              data-m={i}
              aria-pressed={!o.avoid.has(i)}
              onClick={() => act.ooAllow(i)}
              title={`${m.name}${m.range ? ' (' + m.range + ')' : ''}: ${o.avoid.has(i) ? 'taken away, click to allow it' : 'allowed, click to take it away (an outage, no coverage or switched off)'}`}
            >
              <Mk m={i} />
              {m.name}
            </button>
          ))}
        </span>
      </div>
      {o.out.size > 0 && (
        <div className='wif'>
          <span>Unavailable in this what-if:</span>
          {[...o.out].map((id) => (
            <button
              type='button'
              key={id}
              className='chip wx'
              data-act='oo-unout'
              data-id={id}
              title='Bring it back'
              onClick={() => act.ooUnout(id)}
            >
              {outName(id)} unavailable <span aria-hidden='true'>×</span>
            </button>
          ))}
          <button type='button' className='chip' data-act='oo-outclear' onClick={act.ooOutClear}>
            Bring all back
          </button>
        </div>
      )}
      <Board />
      <BoardLegend R={R} />
      <div className='otabs' role='tablist' aria-label='What the frame means'>
        {tabs.map(([k, l]) => (
          <button
            type='button'
            key={k}
            role='tab'
            data-act='oo-tab'
            data-k={k}
            aria-selected={o.tab === k}
            onClick={() => act.ooTab(k)}
          >
            {l}
          </button>
        ))}
      </div>
      <div className='otab' role='tabpanel'>
        {body}
      </div>
      {o.text && (
        <>
          <h3>Text of this frame</h3>
          <p className='sub'>Copying is blocked here; select the text and copy it yourself.</p>
          <textarea
            className='oo-text'
            readOnly
            rows={12}
            aria-label='Text of this frame'
            value={ooText(R)}
          />
        </>
      )}
    </div>
  )
}
