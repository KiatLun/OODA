/* The page: the header (the organisation, what is in it, the search), the control bar (the lens, the Detail level,
   the ring at full width, the Services filter), the ring and the panel side by side with a split between them (in
   Explore, the ring alone at full width, with a card on it for what is picked), and under them the table of links and,
   when the data needed putting right, the data warnings. While the data comes, the panel says so; when it does not
   come, the panel says why and what to do: try again, or sign in when the API asks for it.
   <html data-data="loading|ready|error"> says which, for anything that waits on the page. */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  applyFocus,
  choose,
  dom,
  groupAll,
  groupOnly,
  groupToggle,
  onHash,
  onKey,
  setBase,
  setLens,
  toggleMax,
} from '../app/actions'
import { mName } from '../app/groups'
import { boot, leavesAt, useBoot } from '../app/load'
import { ooCount } from '../app/ooda'
import { computeScene } from '../app/scene'
import { orgOn } from '../app/structure'
import { A, DATA, FULL, GN, GROUPS, LEVELS, M, S, VE, bump, isSample, useApp } from '../app/state'
import { cap } from '../core/model'
import { frameRing, nm } from '../app/tree'
import { fmt, plural } from '../app/util'
import type { GroupInfo, Lens } from '../app/types'
import { Combo } from './Combo'
import { Fig } from '../ring/Ring'
import { Legend } from '../ring/Legend'
import { Details } from '../panels/Explore'
import { GapsPanel } from '../panels/Gaps'
import { FramePanel } from '../panels/Frame'
import { MaxIcon } from '../panels/Ooda'
import { StructurePanel } from '../panels/Structure'
import { TracePanel } from '../panels/Trace'
import { Mk } from '../panels/bits'

/** each channel's colour, as --mc on its .m<i> class: the data's colour (checked to be #hex by the model), or the
 * palette's eight; past the eighth, hues a golden angle apart, so another organisation's channels each keep a colour of
 * their own however many there are */
const chColor = (i: number) =>
  i < 8 ? `var(--s${i + 1})` : `hsl(${Math.round((i * 137.508) % 360)} 58% 47%)`
const channelCss = () =>
  M ? M.mediums.map((m, i) => `.m${i}{--mc:${m.color || chColor(i)}}`).join('') : ''

/** open the data warnings under the page and bring them into view */
function showWarnings() {
  const d = document.getElementById('warnings') as HTMLDetailsElement | null
  if (d) {
    d.open = true
    d.scrollIntoView({ behavior: 'smooth' })
  }
}

/* ---------- the header ---------- */
function Header() {
  const status = useApp((s) => s.status),
    why = useBoot((s) => s.why)
  let meta: ReactNode = 'Loading…'
  if (status === 'error') meta = why ? why.title : 'The data did not load'
  else if (status === 'ready' && M) {
    const nU = M.units.filter((u) => u.people.length).length
    const gTxt =
      GROUPS.length < 2
        ? ''
        : S.groups.size < GROUPS.length
          ? `showing ${S.groups.size} of ${GROUPS.length} ${GN.many} · `
          : `${GROUPS.length} ${GN.many} · `
    meta = (
      <>
        {`${(FULL || M).name}${isSample ? ' (sample, fictional people and traffic)' : ''} · ${gTxt}${fmt(M.people.size)} people in ${fmt(nU)} units · ${fmt(M.links.length)} links · ${plural(M.mediums.length, 'channel')}`}
        {/* what the adapter and the model had to say about the data (an id that leads nowhere, a number sent as text…) */}
        {DATA.warnings.length > 0 && (
          <a
            href='#warnings'
            className='dwarn'
            title={DATA.warnings.join('\n')}
            onClick={(ev) => {
              ev.preventDefault()
              showWarnings()
            }}
          >
            {' · ' + plural(DATA.warnings.length, 'data warning')}
          </a>
        )}
      </>
    )
  }
  return (
    <header className='top'>
      <div>
        <h1>DADR on the comms network</h1>
        <p className='meta' id='meta'>
          {meta}
        </p>
      </div>
      <div className='find'>
        <Combo
          id='q'
          label='Find a person or unit'
          placeholder='Find a person or unit'
          blurOnChoose
          onChoose={choose}
        />
      </div>
    </header>
  )
}

/* ---------- the control bar ---------- */
/** a service's name on its chip: its short name, or its name when that is short, or the first word of it */
const gAbbr = (g: GroupInfo) => g.short || (g.name.length <= 12 ? g.name : g.name.split(/\s+/)[0])
const LENS_BTNS: [Lens, string][] = [
  ['explore', 'Explore'],
  ['trace', 'Trace a route'],
  ['gaps', 'Gaps'],
  ['structure', 'Structure'],
  ['ooda', 'Frame'],
]

function GroupBar() {
  if (GROUPS.length < 2 || S.lens === 'ooda') return <div className='seg gbar' id='gbar' hidden />
  const n = S.groups.size,
    all = n === GROUPS.length
  return (
    <div className='seg gbar' id='gbar' role='group' aria-labelledby='gbl'>
      <span className='seglb' id='gbl'>
        {cap(GN.many)}
      </span>
      {GROUPS.map((g) => {
        const on = S.groups.has(g.id),
          last = on && n === 1
        return (
          <span key={g.id} className={'gch' + (on ? ' on' : '')}>
            <button
              type='button'
              className='gt'
              data-g={g.id}
              aria-pressed={on}
              aria-disabled={last || undefined}
              title={
                last
                  ? `At least one ${GN.one} stays on the chart`
                  : on
                    ? 'Take ' + g.name + ' off the chart'
                    : 'Add ' + g.name + ' to the chart'
              }
              onClick={() => groupToggle(g.id)}
            >
              <svg className='ck' viewBox='0 0 14 14' aria-hidden='true'>
                <rect x='.75' y='.75' width='12.5' height='12.5' rx='3' />
                <path d='M3.6 7.2 6 9.5 10.5 4.7' />
              </svg>
              {gAbbr(g)}
              <span className='n'>{fmt(g.n)}</span>
            </button>
            {!last && (
              <button
                type='button'
                className='go'
                data-gonly={g.id}
                aria-label={'Show only ' + g.name}
                onClick={() => groupOnly(g.id)}
              >
                only
              </button>
            )}
          </span>
        )
      })}
      <button type='button' className='gall' data-gall='1' aria-pressed={all} onClick={groupAll}>
        All
      </button>
    </div>
  )
}

function Bar({ ready }: { ready: boolean }) {
  const on = (n: number) => ` · ${plural(n, 'place')} on the ring`
  const eb = typeof S.base === 'number' && S.base > LEVELS.length ? 'unit' : String(S.base)
  // the Frame tab counts what is on the frame it shows
  const nOo = ready ? (S.fkind === 'structure' ? S.org.only.size : ooCount()) : 0
  return (
    <div className='bar'>
      {/* two rows in every tab: the tabs (and Full width), then the filters, or on the Frame tab why it has none */}
      <div className='brow'>
        <div className='seg' role='group' aria-label='View' id='lens'>
          {LENS_BTNS.map(([l, label]) => (
            <button
              type='button'
              key={l}
              data-lens={l}
              aria-pressed={S.lens === l}
              onClick={() => setLens(l)}
              title={
                l === 'ooda'
                  ? 'Build a frame: a DADR frame (Detect, Assess, Decide, Respond), or a Structure frame (part of the reporting structure)'
                  : l === 'structure'
                    ? 'The reporting structure: every entity under the formation it is in'
                    : undefined
              }
            >
              {label}
              {l === 'gaps' && (
                <span className='n' id='gapn'>
                  {ready && A && A.gaps.length ? ' ' + fmt(A.gaps.length) : ''}
                </span>
              )}
              {l === 'ooda' && (
                <span className='c' id='oon'>
                  {nOo ? ' ' + nOo : ''}
                </span>
              )}
            </button>
          ))}
        </div>
        {/* Explore has no panel: its ring always has the whole width */}
        {!(ready && S.lens === 'explore') && (
          <button
            type='button'
            className='maxb'
            id='max-ring'
            aria-pressed={S.max === 'ring'}
            onClick={() => toggleMax('ring')}
            title={
              S.max === 'ring'
                ? `Back to the ${orgOn() ? 'chart' : 'ring'} and the panel side by side`
                : `Give the ${orgOn() ? 'chart' : 'ring'} the whole width (Esc to come back)`
            }
          >
            <MaxIcon wide={S.max === 'ring'} />
            <span>{S.max === 'ring' ? 'Back to the split' : 'Full width'}</span>
          </button>
        )}
      </div>
      <div className='brow'>
        {/* the Frame tab shows only what is on the frame, worked out on the whole organisation: no Detail levels (nor
            the Services filter) */}
        <div
          className='seg'
          role='group'
          aria-label='Detail level'
          id='base'
          hidden={!ready || S.lens === 'ooda'}
        >
          <span className='seglb'>Detail</span>
          {ready &&
            LEVELS.map((l) => (
              <button
                type='button'
                key={l.k}
                data-base={l.k}
                aria-pressed={eb === String(l.k)}
                title={l.hint + on(leavesAt(l.k))}
                onClick={() => setBase(String(l.k))}
              >
                {l.name}
              </button>
            ))}
          {ready && (
            <>
              <button
                type='button'
                data-base='unit'
                aria-pressed={eb === 'unit'}
                title={'Every unit, with its people folded' + on(leavesAt(Infinity))}
                onClick={() => setBase('unit')}
              >
                Units
              </button>
              <button
                type='button'
                data-base='person'
                aria-pressed={eb === 'person'}
                title={'Everyone, person by person' + on(M.people.size)}
                onClick={() => setBase('person')}
              >
                People
              </button>
            </>
          )}
        </div>
        {ready ? <GroupBar /> : <div className='seg gbar' id='gbar' hidden />}
        {ready && S.lens === 'ooda' && (
          <span className='bnote'>
            A frame is worked out on the whole organisation: no Detail level or {GN.many} filter
          </span>
        )}
      </div>
    </div>
  )
}

/* ---------- the split between the ring and the panel ----------
   Drag it (or focus it and use the arrow keys) to share the width; double-click resets it. The DADR frame and the
   rest each remember their own split (localStorage "oa4-split:ooda" and "oa4-split:other"). */
const splitKey = () => 'oa4-split:' + (frameRing() ? 'ooda' : 'other')
const appInner = (app: HTMLElement) => {
  const cs = getComputedStyle(app)
  return {
    x0: app.getBoundingClientRect().left + parseFloat(cs.paddingLeft),
    w: app.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight),
  }
}
function setSplit(app: HTMLElement, w: number, save: boolean) {
  const v = Math.round(Math.max(320, Math.min(appInner(app).w - 12 - 340, w)))
  app.style.gridTemplateColumns = `${v}px 12px minmax(0,1fr)`
  if (save)
    try {
      localStorage.setItem(splitKey(), String(v))
    } catch {
      /* the split holds for this visit */
    }
}
function applySplit(app: HTMLElement) {
  let w = 0
  try {
    w = +(localStorage.getItem(splitKey()) || 0)
  } catch {
    w = 0
  }
  if (w && !S.max && !app.classList.contains('bare') && innerWidth > 900) setSplit(app, w, false)
  else app.style.gridTemplateColumns = ''
}
function Split({ app }: { app: React.RefObject<HTMLElement | null> }) {
  const [drag, setDrag] = useState(false)
  return (
    <div
      className={'split' + (drag ? ' drag' : '')}
      id='split'
      role='separator'
      aria-orientation='vertical'
      tabIndex={0}
      aria-label='Width of the ring and the panel: drag, or use the left and right arrow keys; double-click to reset'
      title='Drag to share the width between the ring and the panel. Double-click to reset.'
      onPointerDown={(ev) => {
        const el = ev.currentTarget,
          a = app.current
        if (ev.button !== 0 || !a) return
        ev.preventDefault()
        el.setPointerCapture(ev.pointerId)
        setDrag(true)
        const { x0 } = appInner(a),
          move = (e: PointerEvent) => setSplit(a, e.clientX - x0 - 6, true)
        const up = () => {
          setDrag(false)
          el.removeEventListener('pointermove', move)
          el.removeEventListener('pointerup', up)
          el.removeEventListener('pointercancel', up)
        }
        el.addEventListener('pointermove', move)
        el.addEventListener('pointerup', up)
        el.addEventListener('pointercancel', up)
      }}
      onDoubleClick={() => {
        try {
          localStorage.removeItem(splitKey())
        } catch {
          /* nothing kept */
        }
        if (app.current) applySplit(app.current)
      }}
      onKeyDown={(ev) => {
        if ((ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') || !app.current) return
        ev.preventDefault()
        const st = document.getElementById('stage')
        if (st)
          setSplit(
            app.current,
            st.getBoundingClientRect().width + (ev.key === 'ArrowLeft' ? -48 : 48),
            true
          )
      }}
    >
      <span />
    </div>
  )
}

/* ---------- the panel ---------- */
function PanelBody() {
  const status = useApp((s) => s.status),
    b = useBoot()
  if (status === 'loading') {
    return (
      <>
        <h2>Loading the data</h2>
        <p className='sub'>From the API at {b.apiBaseUrl}…</p>
      </>
    )
  }
  if (status === 'error' || !M) {
    const why = b.why
    return (
      <div className='loaderr'>
        <h2>{why ? why.title : 'The data did not load'}</h2>
        {why && <p className='warnt'>{why.detail}</p>}
        {why && why.hint && <p className='sub'>{why.hint}</p>}
        <div className='row'>
          {why && why.signIn && (
            <a className='btn' id='data-signin' href={why.signIn}>
              Sign in
            </a>
          )}
          <button
            type='button'
            className={'btn' + (why && why.signIn ? ' ghost' : '')}
            id='data-retry'
            onClick={() => {
              void boot()
            }}
          >
            Try again
          </button>
        </div>
      </div>
    )
  }
  // Explore has no panel once the data is in: what is picked gets a card on the ring
  return S.lens === 'ooda' ? (
    <FramePanel />
  ) : S.lens === 'structure' ? (
    <StructurePanel />
  ) : S.lens === 'trace' ? (
    <TracePanel />
  ) : S.lens === 'gaps' ? (
    <GapsPanel />
  ) : null
}

/* ---------- under the workstation: the table of links, and the data warnings ---------- */
function LinkTable() {
  const rows = [...VE].sort((a, b) => b.count - a.count).slice(0, 500)
  return (
    <>
      <table>
        <thead>
          <tr>
            <th>From</th>
            <th>To</th>
            <th>Channel</th>
            <th className='num'>Messages</th>
            <th className='num'>Person pairs</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((e) => (
            <tr key={e.k}>
              <td>{nm(e.s.ref)}</td>
              <td>{nm(e.t.ref)}</td>
              <td>
                <Mk m={e.m} /> {mName(e.m)}
              </td>
              <td className='num'>{fmt(e.count)}</td>
              <td className='num'>{fmt(e.links.length)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {VE.length > 500 && <p className='sub'>The 500 busiest of {fmt(VE.length)} links.</p>}
      {!VE.length && (
        <p className='sub'>
          {frameRing()
            ? 'The DADR frame shows only the frame on the ring: its routes are in the panel.'
            : orgOn()
              ? 'The chart shows the reporting lines, not the traffic: the links are on the ring in Explore, Trace and Gaps.'
              : 'No links on screen.'}
        </p>
      )}
    </>
  )
}

function Below({ ready }: { ready: boolean }) {
  const [tbl, setTbl] = useState(false)
  return (
    <section className='below'>
      <details id='tbl' onToggle={(ev) => setTbl(ev.currentTarget.open)}>
        <summary>Table view of the links on screen</summary>
        <div className='scroll' id='tblbox'>
          {tbl && ready && <LinkTable />}
        </div>
      </details>
      {/* what the adapter and the model had to put right or leave out: the header's "· N data warnings" opens it */}
      {ready && DATA.warnings.length > 0 && (
        <details id='warnings'>
          <summary>{`${plural(DATA.warnings.length, 'data warning')} about ${DATA.from}`}</summary>
          <div>
            <ul className='warns'>
              {DATA.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
        </details>
      )}
    </section>
  )
}

/* ---------- the page ---------- */
export function App() {
  useApp((s) => s.v)
  const status = useApp((s) => s.status),
    ready = status === 'ready' && !!M
  const appRef = useRef<HTMLElement>(null),
    stageRef = useRef<HTMLElement>(null),
    panelRef = useRef<HTMLElement>(null)
  const [stageW, setStageW] = useState(0)
  const [narrow, setNarrow] = useState(() => matchMedia('(max-width:900px)').matches)

  useEffect(() => {
    document.addEventListener('keydown', onKey)
    window.addEventListener('hashchange', onHash)
    const mq = matchMedia('(max-width:900px)'),
      onMq = () => setNarrow(mq.matches)
    mq.addEventListener('change', onMq)
    const onResize = () => {
      const a = appRef.current
      if (a && a.style.gridTemplateColumns) applySplit(a)
    }
    window.addEventListener('resize', onResize)
    void boot()
    // the names round the ring are measured in Inter: draw it again once the fonts are in
    void document.fonts?.ready.then(() => {
      if (M) {
        computeScene()
        bump()
      }
    })
    return () => {
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('hashchange', onHash)
      mq.removeEventListener('change', onMq)
      window.removeEventListener('resize', onResize)
    }
  }, [])
  useLayoutEffect(() => {
    const st = stageRef.current!
    setStageW(st.clientWidth)
    const ro = new ResizeObserver(() => setStageW(st.clientWidth))
    ro.observe(st)
    return () => ro.disconnect()
  }, [])
  // after every render: the split as the lens keeps it, and the focus where the last action asked for it
  useLayoutEffect(() => {
    if (appRef.current) applySplit(appRef.current)
    dom.panel = panelRef.current
    applyFocus()
  })

  // the legend floats on the ring whenever the ring has the room, and sits above it only on a phone
  const legendOver = !narrow && stageW >= 460
  // Explore is the ring alone, at full width: what is picked gets its details in a card over the ring (under it on a
  // phone) instead of a panel
  const bare = ready && S.lens === 'explore'
  const appCls =
    'app' +
    (bare ? ' bare' : frameRing() ? ' wide' : '') +
    (bare ? '' : S.max === 'ring' ? ' max-ring' : S.max === 'panel' ? ' max-panel' : '')
  return (
    <>
      <style id='mstyle'>{ready ? channelCss() : ''}</style>
      <div className='screen'>
        <Header />
        <Bar ready={ready} />
        <main className={appCls} ref={appRef}>
          <section className='stage' id='stage' aria-label='Network' ref={stageRef}>
            {ready && !legendOver && !orgOn() && <Legend over={false} />}
            <Fig legendOver={ready && legendOver} cardOver={bare && !narrow} />
            {bare && narrow && <Details over={false} />}
          </section>
          {!bare && <Split app={appRef} />}
          {!bare && (
            <aside className='panel' id='panel' aria-live='polite' ref={panelRef}>
              <PanelBody />
            </aside>
          )}
        </main>
      </div>
      <Below ready={ready} />
    </>
  )
}
