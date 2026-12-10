/* The Trace lens: routes that visit their stops in order (A → B → C…), each leg traced through people who actually
   talk to each other, on the channels allowed; the what-if (channels taken away, units made unavailable, links taken
   down); and for the leg shown, can A reach B channel by channel, and what would cut it, force it onto one channel or
   protect it. */
import { Fragment, type ReactNode } from 'react'
import { act, setStop, setStopLevel } from '../app/actions'
import { LET, ROUTE_MAX, STOP_MAX } from '../app/consts'
import { chain, gAbbr, gName, mName, mNames, refOf } from '../app/groups'
import { article } from '../app/levels'
import { A, GN, LEVELS, M, S } from '../app/state'
import {
  RT,
  availOf,
  endName,
  endSub,
  hasTxt,
  hiddenStop,
  legStatus,
  linkName,
  orList,
  outName,
  rNum,
  reachFor,
  routeSegs,
  routeStatus,
  routeView,
  solveFor,
  unitNm,
  whatIf,
  type Place,
} from '../app/trace'
import { nm, realRef } from '../app/tree'
import { andList, plural, typeName } from '../app/util'
import type { Ref } from '../core/types'
import type { CutAnswer, ForceAnswer } from '../core/solver'
import type { HopM, Leg, Route, RouteView } from '../app/types'
import { Combo } from '../ui/Combo'
import { Mk, Warn, joinNodes } from './bits'

const allowAll = () => M.mediums.map((_, i) => i)
const ChanChip = ({ m, title }: { m: number; title: string }) => (
  <button
    type='button'
    className={'chip m' + m}
    data-act='allow'
    data-m={m}
    title={title}
    onClick={() => act.allow(m)}
  >
    <Mk m={m} />
    {mName(m)}
  </button>
)

/* ---------- the what-if: which one channel the route can't lose, or which would fix it ---------- */
function WhatIfBox({ rt }: { rt: Route }) {
  const w = whatIf(rt),
    st = routeStatus(rt)
  if (!w) return null
  const leg = (i: number) => `${LET[i]} → ${LET[i + 1]}`
  const rows: ReactNode[] = []
  if (st.kind === 'none') {
    if (w.fix.length)
      rows.push(
        <>
          <b>To fix it, allow</b>{' '}
          {joinNodes(
            w.fix.map((x) => <ChanChip key={x.m} m={x.m} title={'Allow ' + mName(x.m)} />),
            ' or '
          )}
          {w.fix.every((x) => x.kind === 'possible') ? (
            <>
              {' '}
              <span className='fine'>(possible, though nobody uses that link yet)</span>
            </>
          ) : null}
        </>
      )
    if (w.shadowFix)
      rows.push(
        <>
          <b>Counting off-plan traffic</b>, it gets through: untick “Only channels each unit is set
          up for”.
        </>
      )
    if (!rows.length)
      rows.push(
        S.trace.avoid.size ? (
          <>
            <b>No single channel fixes it.</b> See the broken leg below for what to set up.
          </>
        ) : (
          <>
            <b>No channel fixes it.</b> See the broken leg below for what to set up.
          </>
        )
      )
  } else {
    rows.push(
      w.need.length ? (
        <>
          <b>Can’t lose</b>{' '}
          {w.need.map((x, i) => (
            <Fragment key={i}>
              {i ? ' ' : null}
              <ChanChip m={x.m} title={'Take ' + mName(x.m) + ' away'} />{' '}
              <span className='fine'>breaks {leg(x.at)}</span>
            </Fragment>
          ))}
        </>
      ) : (
        <>
          <b>No single point of failure:</b> take away any one channel and the message still gets
          through.
        </>
      )
    )
    if (w.weak.length)
      rows.push(
        <>
          <b>Without</b>{' '}
          {joinNodes(
            w.weak.map((x) => (
              <ChanChip key={x.m} m={x.m} title={'Take ' + mName(x.m) + ' away'} />
            )),
            ' or '
          )}{' '}
          it is only possible, not traced.
        </>
      )
  }
  return (
    <div className='whatif'>
      <p className='wh'>
        What if a channel changes? <span className='fine'>Click a channel to try it.</span>
      </p>
      {rows.map((r, i) => (
        <p key={i}>{r}</p>
      ))}
    </div>
  )
}

/* ---------- a route at a glance ---------- */
const Hbar = ({ h, pos }: { h: { ms: HopM[] }; pos: boolean }) => (
  <span className='hb'>
    {h.ms.map((x, i) => (
      <b key={i} className={'m' + x.m + (pos ? ' pos' : x.shadow ? ' sh' : '')} />
    ))}
  </span>
)
function RouteLine({ rt }: { rt: Route }) {
  const st = routeStatus(rt)
  if (st.kind === 'hidden')
    return (
      <Warn>
        Stop {LET[st.at]} is in {article(GN.one)} {GN.one} not on the chart
      </Warn>
    )
  if (rt.stops.some((x) => !x)) return <>Set every stop</>
  const vs = rt.legs.map(routeView)
  const hops = vs.reduce((k, v) => k + (v ? v.hops.length : 0), 0)
  const sh = vs.reduce(
    (k, v) =>
      k +
      (v && v.kind === 'observed' ? v.hops.filter((h) => h.ms.every((x) => x.shadow)).length : 0),
    0
  )
  const head =
    st.kind === 'traced' ? (
      <>
        <span className='okt'>Traceable</span> · {plural(hops, 'hop')}
      </>
    ) : st.kind === 'possible' ? (
      <>Possible, not used yet · {plural(hops, 'hop')}</>
    ) : st.kind === 'none' ? (
      <Warn>
        Breaks at {LET[st.at]} → {LET[st.at + 1]}
      </Warn>
    ) : null
  return (
    <>
      {head}
      {sh && st.kind !== 'none' ? (
        <>
          {' '}
          · <Warn>{plural(sh, 'off-plan hop')}</Warn>
        </>
      ) : null}
      <span className={'bc' + (hops > 12 ? ' long' : '')} aria-hidden='true'>
        {vs.map((v, i) => (
          <Fragment key={i}>
            {i ? <span className='sep' /> : null}
            {!v || v.kind === 'none' ? (
              <span className='brk'>✕</span>
            ) : (
              v.hops.map((h, j) => <Hbar key={j} h={h} pos={v.kind !== 'observed'} />)
            )}
          </Fragment>
        ))}
      </span>
    </>
  )
}

/* ---------- a leg, step by step ---------- */
const handoff = (a: HopM[], b: HopM[]) => {
  const x = a.map((h) => h.m),
    y = b.map((h) => h.m)
  return x.length === y.length && x.every((m) => y.includes(m))
    ? 'passes it on by ' + orList(y.map(mName))
    : 'relays: receives on ' + orList(x.map(mName)) + ', sends on ' + orList(y.map(mName))
}
function mediumSentence(hops: { ms: HopM[] }[]) {
  const n = hops.length,
    c = new Map<number, number>()
  let multi = 0,
    sw = 0
  hops.forEach((h, i) => {
    h.ms.forEach((x) => c.set(x.m, (c.get(x.m) || 0) + 1))
    if (h.ms.length > 1) multi++
    if (i) {
      const prev = new Set(hops[i - 1].ms.map((x) => x.m))
      if (!h.ms.some((x) => prev.has(x.m))) sw++
    }
  })
  const parts = [...c.entries()]
    .sort((x, y) => y[1] - x[1])
    .map(([m, k]) => `${k} ${k === 1 ? 'uses' : 'use'} ${mName(m)}`)
  let by =
    n === 1
      ? hops[0].ms.length > 1
        ? `The one hop runs on ${andList(hops[0].ms.map((x) => mName(x.m)))} side by side.`
        : `The one hop uses ${mName(hops[0].ms[0].m)}.`
      : c.size === 1
        ? `All ${n} hops use ${mName([...c.keys()][0])}.`
        : `Of the ${n} hops, ${andList(parts)}.`
  if (n > 1 && multi)
    by += ` ${multi === 1 ? 'One hop runs' : multi + ' hops run'} on more than one channel.`
  return (sw ? `Has to change channel ${plural(sw, 'time')}. ` : '') + by
}
function RouteStrip({ hops }: { hops: { ms: HopM[] }[] }) {
  return (
    <>
      <div className='mstrip'>
        {hops.map((h, i) => (
          <Fragment key={i}>
            {i ? <span className='ar'>→</span> : null}
            <span className='mp'>
              <span className='mks'>
                {h.ms.map((x, j) => (
                  <i key={j} className={'m' + x.m} />
                ))}
              </span>
              {h.ms.map((x) => mName(x.m)).join(' + ')}
              {h.ms.every((x) => x.shadow) ? (
                <>
                  {' '}
                  <i className='ico' title='off-plan' />
                </>
              ) : null}
            </span>
          </Fragment>
        ))}
      </div>
      <p className='sub'>{mediumSentence(hops)}</p>
    </>
  )
}
const lackOf = (L: NonNullable<HopM['L']>) => [
  ...new Set(
    [L.lackA ? L.a.unit.name : null, L.lackB ? L.b.unit.name : null].filter((x): x is string => !!x)
  ),
]
function HopLi({ h, kind, who }: { h: { ms: HopM[] }; kind: RouteView['kind']; who?: string }) {
  return (
    <li className='hop'>
      <span className='wire'>
        {h.ms.map((x, i) => (
          <i
            key={i}
            className={'m' + x.m + (kind !== 'observed' ? ' pos' : x.shadow ? ' sh' : '')}
          />
        ))}
      </span>
      {who ? <span className='hm hv'>{who}</span> : null}
      {h.ms.length > 1 ? <span className='hm'>{h.ms.length} channels on this hop:</span> : null}
      {h.ms.map((x, i) => (
        <span className='hm' key={i}>
          <b>{mName(x.m)}</b>
          {kind === 'observed' ? (
            <>
              {' '}
              · {plural(x.n || 0, 'message')}
              {x.shadow ? (
                <>
                  {' '}
                  · <Warn>off-plan: not set up at {andList(lackOf(x.L!))}</Warn>
                </>
              ) : null}
            </>
          ) : kind === 'relay' ? (
            x.n ? (
              ` · ${plural(x.n, 'message')} between these units today`
            ) : (
              <>
                {' '}
                · <Warn>no traffic yet</Warn>
              </>
            )
          ) : (
            ' · both are set up for it, no traffic yet'
          )}
        </span>
      ))}
    </li>
  )
}
/* the panel lists a route the way the ring shows it: steps inside the same folded unit or formation are one place, so
   its numbers match the badges on the ring */
const isFolded = (pl: Place, v: RouteView) =>
  pl.idx.length > 1 || realRef(pl.n.ref) !== v.nodes[pl.idx[0]]
const lvName = () =>
  typeof S.base === 'number'
    ? (LEVELS[S.base - 1] || { name: 'Units' }).name
    : S.base === 'unit'
      ? 'Units'
      : 'People'
const subOf = (x: Ref) =>
  x.kind === 'person' ? (x.role ? x.role + ' · ' : '') + x.unit.name : typeName(x)
function PlaceLi({ pl, v, lab, extra }: { pl: Place; v: RouteView; lab: string; extra: string }) {
  const ref = realRef(pl.n.ref),
    xs = pl.idx.map((i) => v.nodes[i]),
    inner = pl.idx.slice(1).map((i) => v.hops[i - 1])
  const ms = [...new Set(inner.flatMap((h) => h.ms.map((x) => x.m)))].sort((a, b) => a - b)
  const offp = v.kind === 'observed' ? inner.filter((h) => h.ms.every((x) => x.shadow)).length : 0
  const up = chain(ref)
    .filter((n) => n !== M.root)
    .slice(0, 2)
    .reverse()
    .map((n) => n.name)
    .join(' › ')
  const canOpen = ref.kind !== 'person' && (ref.kids.length > 0 || ref.people.length > 0)
  return (
    <li className='st pl'>
      <span className='abdot'>{lab}</span>
      <span className='who'>
        <span className='plh'>
          <b>{nm(pl.n.ref)}</b>
          {canOpen && (
            <button
              type='button'
              className='pk'
              data-act='open'
              data-id={ref.id}
              title={'Open ' + ref.name + ' on the chart'}
              onClick={() => act.open(ref.id)}
            >
              Show inside
            </button>
          )}
        </span>
        <span>{typeName(ref) + (up ? ' · ' + up : '')}</span>
        <span className='pch'>
          {xs.length === 1 && xs[0].kind === 'person' ? (
            <span className='pn'>{xs[0].name + (xs[0].role ? ' · ' + xs[0].role : '')}</span>
          ) : (
            xs.map((x, i) => (
              <Fragment key={i}>
                {i ? <span className='ar'> → </span> : null}
                <span className='pn' title={subOf(x)}>
                  {x.name}
                </span>
              </Fragment>
            ))
          )}
        </span>
        {inner.length ? (
          <span className='has'>
            {plural(inner.length, 'hop')} inside, on {andList(ms.map(mName))}
            {offp ? (
              <>
                {' '}
                · <Warn>{plural(offp, 'off-plan hop')}</Warn>
              </>
            ) : null}
          </span>
        ) : null}
        {extra ? <span className='relay'>{extra}</span> : null}
      </span>
    </li>
  )
}
function LevelNote({ seq, v }: { seq: Place[]; v: RouteView }) {
  const nIn = seq.reduce((k, pl) => k + pl.idx.length - 1, 0),
    n = v.hops.length
  const lead =
    S.base === 'person' ? (
      <>With some units folded on the ring,</>
    ) : (
      <>
        At <b>{lvName()}</b> detail
      </>
    )
  const body =
    seq.length === 1
      ? `the whole leg stays inside ${nm(seq[0].n.ref)}: ${n === 1 ? 'its one hop is' : `all ${n} hops are`} inside it`
      : `this leg runs through ${seq.length} places on the ring: ${plural(seq.length - 1, 'hop')} between them${nIn ? `, ${nIn} inside them` : ''}`
  return (
    <p className='lvn'>
      {lead} {body}. <b>Show inside</b> opens a place on the ring
      {S.base === 'person' ? (
        ''
      ) : (
        <>
          ; <b>People</b> shows every person
        </>
      )}
      .
    </p>
  )
}
const NodeLi = ({ x, lab, relay }: { x: Ref; lab: string; relay: string }) => (
  <li className='st'>
    <span className='abdot'>{lab}</span>
    <span className='who'>
      <b>{x.name}</b>
      <span>
        {x.kind === 'person'
          ? (x.role ? x.role + ' · ' : '') + x.unit.name
          : typeName(x) + ' · ' + plural(x.nPeople, 'person', 'people')}
      </span>
      <span className='has'>{hasTxt(x)}</span>
      {relay ? <span className='relay'>{relay}</span> : null}
    </span>
  </li>
)

/* ---------- the stops ---------- */
function LevelSelects({ rt, w }: { rt: Route; w: number }) {
  const x = refOf(rt.stops[w])
  const path: Ref[] = x ? [...chain(x).reverse().slice(1), x] : []
  const lab = (e: Ref) =>
    e.kind === 'person'
      ? e.name + (e.role ? ' · ' + e.role : '')
      : e.name + (e.isUnit ? ` (${e.nPeople})` : '')
  const lvlName = (kids: Ref[]) =>
    kids[0].kind === 'person'
      ? 'person'
      : kids.every((k) => k.kind !== 'person' && k.isUnit)
        ? 'unit'
        : typeName(kids[0]).toLowerCase()
  const sel = (k: number, kids: Ref[], first: { value: string; label: string }) => (
    <select
      key={k}
      data-r={rt.id}
      data-s={w}
      data-lvl={k}
      aria-label={`Route ${rNum(rt)} stop ${LET[w]}: ${lvlName(kids)}`}
      value={path[k] ? path[k].id : first.value}
      onChange={(e) => setStopLevel(rt.id, w, k, e.target.value)}
    >
      <option value={first.value}>{first.label}</option>
      {kids.map((c) => (
        <option key={c.id} value={c.id}>
          {lab(c)}
        </option>
      ))}
    </select>
  )
  const out = [
    sel(
      0,
      M.root.kids.filter((c) => c.nPeople),
      { value: '', label: 'Choose…' }
    ),
  ]
  for (let k = 1; k <= path.length; k++) {
    const par = path[k - 1]
    if (par.kind === 'person') break
    const kids: Ref[] = par.isUnit
      ? [...par.people].sort((u, v) => u.name.localeCompare(v.name))
      : par.kids.filter((c) => c.nPeople)
    if (!kids.length) break
    out.push(
      sel(k, kids, { value: par.id, label: (par.isUnit ? 'Anyone in ' : 'All of ') + par.name })
    )
  }
  return <>{out}</>
}
function StopEditor({ rt, i }: { rt: Route; i: number }) {
  const L = LET[i],
    tr = S.trace,
    id = rt.stops[i],
    role = i === 0 ? 'Start' : i === rt.stops.length - 1 ? 'End' : 'Then'
  const del =
    rt.stops.length > 2 ? (
      <button
        type='button'
        className='pk'
        data-act='delstop'
        data-s={i}
        aria-label={'Remove stop ' + L}
        onClick={() => act.delStop(i)}
      >
        ×
      </button>
    ) : null
  const hid = tr.edit !== i ? hiddenStop(id) : null
  if (hid) {
    return (
      <div className='endp endc hid'>
        <span className='abdot'>{L}</span>
        <span className='endv'>
          <b>{hid.name}</b>
          <span>
            {hid.sub} · in {gName(hid.g)}, not on the chart
          </span>
        </span>
        <span className='sbtn'>
          {hid.g && (
            <button
              type='button'
              className='pk'
              data-act='gshow'
              data-g={hid.g.id}
              aria-label={'Show ' + hid.g.name + ' on the chart'}
              onClick={() => act.gshow(hid.g!.id)}
            >
              Show {gAbbr(hid.g)}
            </button>
          )}
          <button
            type='button'
            className='pk'
            data-act='edit'
            data-s={i}
            onClick={() => act.edit(i)}
          >
            Change
          </button>
          {del}
        </span>
      </div>
    )
  }
  if (id && tr.edit !== i) {
    return (
      <div className='endp endc'>
        <span className='abdot'>{L}</span>
        <span className='endv'>
          <b>{endName(id)}</b>
          <span>{endSub(id)}</span>
        </span>
        <span className='sbtn'>
          <button
            type='button'
            className='pk'
            data-act='edit'
            data-s={i}
            onClick={() => act.edit(i)}
          >
            Change
          </button>
          {del}
        </span>
      </div>
    )
  }
  return (
    <div className='endp'>
      <div className='endl'>
        <span className='abdot'>{L}</span>
        <span className='endt'>{role}</span>
        <button
          type='button'
          className='pk'
          data-act='pick'
          data-s={i}
          aria-pressed={tr.pick === i}
          onClick={() => act.pick(i)}
        >
          {tr.pick === i ? 'Click the chart' : 'Pick on chart'}
        </button>
        {id ? (
          <button
            type='button'
            className='pk'
            data-act='edit'
            data-s=''
            onClick={() => act.edit(null)}
          >
            Done
          </button>
        ) : null}
        {del}
      </div>
      <div className='sels'>
        <LevelSelects rt={rt} w={i} />
      </div>
      <Combo
        id={'tq-' + i}
        label={'Search for stop ' + L}
        placeholder='…or search a name, unit or role'
        type='text'
        data={{ 'data-stop': String(i) }}
        onChoose={(pid) => setStop(i, pid)}
      />
      {id ? <p className='endsub'>{endSub(id)}</p> : null}
    </div>
  )
}

/* ---------- cut, force or protect a leg (core/solver.ts), under the what-if above ---------- */
type Try = { avoid?: number[]; out?: string[]; ban?: string[] }
const TryBtn = ({ w, label = 'Try it' }: { w: Try; label?: string }) => (
  <button
    type='button'
    className='pk sm'
    data-act='tr-try'
    data-w={JSON.stringify(w)}
    onClick={() => act.trTry(w)}
  >
    {label}
  </button>
)
const SvRow = ({
  what,
  size,
  detail,
  w,
}: {
  what: ReactNode
  size: string
  detail: ReactNode
  w: Try | null
}) => (
  <li>
    <div className='anst'>
      <b>{what}</b>
      {size ? <span className='n'>{size}</span> : null}
      {detail ? <span className='d'>{detail}</span> : null}
    </div>
    {w ? <TryBtn w={w} /> : null}
  </li>
)
function SvAnswers({ ans, mode, m }: { ans: CutAnswer; mode: 'cut' | 'force'; m?: number }) {
  const verb = mode === 'cut' ? 'cut it' : `leave only routes over ${mName(m!)}`
  const out: ReactNode[] = []
  if (ans.bands) {
    const [first, ...rest] = ans.bands.sets
    out.push(
      <SvRow
        key='b'
        what={`Take down ${andList(first.map(mName))}`}
        size={plural(ans.bands.size, 'channel')}
        w={{ avoid: first }}
        detail={
          rest.length
            ? 'Or ' + rest.map((s) => andList(s.map(mName))).join('; or ') + '.'
            : 'Everywhere: every link on ' +
              (ans.bands.size > 1 ? 'these channels' : 'it') +
              ' goes quiet.'
        }
      />
    )
  } else
    out.push(
      <SvRow
        key='b'
        what='No set of channels'
        size=''
        detail={`Every set of channels that would ${verb} cuts it off altogether.`}
        w={null}
      />
    )
  const u = ans.units!
  if (u.units) {
    out.push(
      <SvRow
        key='u'
        what={`Make ${andList(u.units.map(unitNm))} unavailable`}
        size={plural(u.units.length, 'unit')}
        w={{ out: u.units.map((x) => x.id) }}
        detail={
          u.units.length === 1
            ? mode === 'cut'
              ? 'Every route goes through it.'
              : `Every route that avoids ${mName(m!)} goes through it.`
            : 'Every route goes through one of them.'
        }
      />
    )
  } else {
    const why: Record<string, string> = {
      direct: 'The two ends talk directly: there is no unit in between.',
      same: 'They are in the same unit.',
      kills: `Losing the units that would ${verb} cuts it off altogether.`,
      unchecked: 'None found unit to unit.',
    }
    out.push(
      <SvRow
        key='u'
        what='No unit to make unavailable'
        size=''
        detail={why[u.none] || ''}
        w={null}
      />
    )
  }
  const l = ans.links!
  if (l.links) {
    out.push(
      <SvRow
        key='l'
        what={`Take down ${plural(l.links.length, 'link')}`}
        size=''
        w={{ ban: l.links.map((x) => x.key) }}
        detail={
          l.links
            .slice(0, 4)
            .map((x) => linkName(x.key))
            .join('; ') +
          (l.links.length > 4 ? ` and ${l.links.length - 4} more` : '') +
          '. A link is two units on one channel.'
        }
      />
    )
  } else
    out.push(
      <SvRow
        key='l'
        what='No set of links'
        size=''
        detail={
          l.none === 'kills'
            ? `Taking down the links that would ${verb} cuts it off altogether.`
            : ''
        }
        w={null}
      />
    )
  return <ol className='ans'>{out}</ol>
}
function ForceAns({ f, m, a, b }: { f: ForceAnswer | null; m: number; a: string; b: string }) {
  const mn = mName(m)
  if (!f || f.same || !f.connected) return null
  const aloneBtn = f.onlyOn ? (
    <div className='ex'>
      <TryBtn w={{ avoid: allowAll().filter((i) => i !== m) }} label={`Keep it on ${mn} alone`} />
    </div>
  ) : null
  const alone = f.onlyOn
    ? `${mn} alone also carries a route, hop after hop.`
    : `${mn} alone does not carry a route: some hops need another channel.`
  if (f.blocked)
    return (
      <p className='sub warnt'>{mn} is down in this what-if. Allow it again to force onto it.</p>
    )
  if (f.never)
    return (
      <p className='sub warnt'>
        No route from {a} to {b} can use {mn}.
      </p>
    )
  if (f.already)
    return (
      <>
        <p className='sub'>
          <span className='okt'>Every route already uses {mn}.</span> {alone}
        </p>
        {aloneBtn}
      </>
    )
  return (
    <>
      <SvAnswers ans={f} mode='force' m={m} />
      <p className='sub'>{alone}</p>
      {aloneBtn}
    </>
  )
}
function Solve({ lg, la, lb }: { lg: Leg; la: string; lb: string }) {
  const r = solveFor(lg)
  if (!r) return null
  const a = r.F.ref.name,
    b = r.D.ref.name,
    c = r.cut,
    tr = S.trace
  const head = (
    <h3>
      Cut, force or protect {la} → {lb}
    </h3>
  )
  if (c.same)
    return (
      <section className='solve'>
        {head}
        <p className='sub'>
          {a} and {b} overlap: there is nothing between them to cut.
        </p>
      </section>
    )
  if (!c.connected)
    return (
      <section className='solve'>
        {head}
        <p className='sub'>
          Nothing from {a} reaches {b} in this what-if, so there is nothing left to cut.
          {tr.avoid.size || tr.out.size || tr.ban.size ? ' Clear the what-if to start again.' : ''}
        </p>
      </section>
    )
  const one: string[] = []
  if (c.bands && c.bands.size === 1) one.push(...c.bands.sets.map((s) => mName(s[0])))
  if (c.units && c.units.units && c.units.units.length === 1) one.push(unitNm(c.units.units[0]))
  if (c.links && c.links.links && c.links.links.length === 1)
    one.push(`the ${linkName(c.links.links[0].key)} link`)
  return (
    <section className='solve'>
      {head}
      <h4>Protect</h4>
      <p className='sub'>
        {one.length
          ? `Every route from ${a} to ${b} needs ${andList(one)}. Lose ${one.length > 1 ? 'any one of them' : 'it'} and ${b} is cut off.`
          : `No single channel, unit or link carries every route from ${a} to ${b}.`}
      </p>
      <h4>Cut it</h4>
      <p className='sub'>
        The fewest to take down or make unavailable so that nothing from {a} reaches {b}.
      </p>
      <SvAnswers ans={c} mode='cut' />
      <h4>Force it onto one channel</h4>
      <p className='sub'>
        Pick a channel: the fewest to switch off so that every route left uses it, while {a} still
        reaches {b}.
      </p>
      <div className='fpick' role='group' aria-label='Channel to force it onto'>
        {M.mediums.map((m, i) => (
          <button
            type='button'
            key={i}
            className={'chip m' + i}
            data-act='tr-force'
            data-m={i}
            aria-pressed={tr.force === i}
            onClick={() => act.trForce(i)}
          >
            <Mk m={i} />
            {m.name}
          </button>
        ))}
      </div>
      {tr.force != null && <ForceAns f={r.force} m={tr.force} a={a} b={b} />}
      <p className='sub sm'>
        Try it applies the answer as a what-if, on the ring and in the route above.
      </p>
    </section>
  )
}

/* ---------- can A reach B, channel by channel ---------- */
function Reach({ lg, la, lb }: { lg: Leg; la: string; lb: string }) {
  const r = lg.res
  if (!r || r.overlap) return null
  const R = reachFor(lg),
    tr = S.trace,
    n = M.mediums.length
  const ans = (x: { hops: number; shadow: number } | null, both?: boolean) =>
    x ? (
      <>
        <span className='okt'>Yes</span>, {plural(x.hops, 'hop')}
        {x.shadow ? (
          <>
            {' '}
            <span className='fine'>({plural(x.shadow, 'off-plan hop')})</span>
          </>
        ) : null}
      </>
    ) : (
      <>
        <b className='rno'>No</b>
        {both ? (
          <>
            {' '}
            <span className='fine'>(both are set up for it, but nobody has used it)</span>
          </>
        ) : null}
      </>
    )
  const btn = (x: unknown, m: number | null) => {
    if (!x) return null
    const cur = m == null ? !tr.avoid.size : tr.avoid.size === n - 1 && !tr.avoid.has(m)
    return (
      <button
        type='button'
        className='pk sm'
        data-act='tr-only'
        data-m={m == null ? 'all' : m}
        aria-pressed={cur}
        title={
          cur ? 'This is what the chips allow now' : 'Allow only these channels in the chips above'
        }
        onClick={() => act.trOnly(m == null ? 'all' : m)}
      >
        {cur ? 'Shown' : 'Show'}
      </button>
    )
  }
  const what = [
    tr.sanctioned ? 'on-plan links only' : '',
    tr.out.size || tr.ban.size ? 'with what is unavailable or down in the what-if' : '',
  ].filter(Boolean)
  return (
    <div className='reach'>
      <h4>
        Can {la} reach {lb}? Channel by channel
      </h4>
      <p className='sub sm'>
        Over the traffic on record, every hop on the channel of the row
        {what.length ? ', ' + what.join(', ') : ''}. This ignores the channel chips; <b>Show</b>{' '}
        sets the chips to that row.
      </p>
      <table className='gmt rch'>
        <tbody>
          <tr>
            <th scope='row'>Any channel</th>
            <td>{ans(R.any)}</td>
            <td>{btn(R.any, null)}</td>
          </tr>
          {M.mediums.map((m, i) => (
            <tr key={i}>
              <th scope='row'>
                <Mk m={i} />
                {m.name} only
              </th>
              <td>{ans(R.only[i], r.F.avail.has(i) && r.D.avail.has(i))}</td>
              <td>{btn(R.only[i], i)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function RouteDetail({
  lg,
  la = 'A',
  lb = 'B',
  off = 0,
}: {
  lg: Leg
  la?: string
  lb?: string
  off?: number
}) {
  const r = lg.res
  if (!r)
    return (
      <>
        <p className='verdict'>{lg.from ? 'Now set B.' : 'Set A to begin.'}</p>
        <p className='sub'>
          Use the dropdowns or search above, or click the chart (a unit opens a list of its people).
        </p>
      </>
    )
  const nmOf = (x: { ref: Ref }) => x.ref.name,
    v = routeView(lg)!,
    av = S.trace.avoid
  const blocked = av.size ? ' with ' + andList([...av].map(mName)) + ' not allowed' : ''
  const hasLeft = (x: Ref) => {
    const a = [...availOf(x)].filter((m) => !av.has(m))
    return a.length
      ? 'has ' + andList(mNames(new Set(a)))
      : av.size
        ? 'has no channel left'
        : 'is not set up for any channel'
  }
  let verdict: ReactNode
  if (r.overlap) verdict = `${nmOf(r.D)} and ${nmOf(r.F)} overlap, so there is nothing to trace.`
  else if (r.direct.length)
    verdict = `They talk directly on ${andList(r.direct.map((d) => mName(d.m) + (d.shadow ? ' (off-plan)' : '')))}.`
  else if (v.kind === 'none')
    verdict = (
      <Warn>
        Not possible: {nmOf(r.F)} cannot reach {nmOf(r.D)}
        {blocked}.
      </Warn>
    )
  else if (r.shared.length)
    verdict = `No direct link yet, but both have ${andList(r.shared.map(mName))}, so they could talk directly.`
  else
    verdict = 'No direct link and no planned channel in common, so the message has to be relayed.'
  const top = (
    <>
      <p className='verdict2'>{verdict}</p>
      <p className='sub'>
        {la}: {nmOf(r.F)} {hasLeft(r.F.ref)}. {lb}: {nmOf(r.D)} {hasLeft(r.D.ref)}.
        {av.size ? ' Not allowed: ' + andList([...av].map(mName)) + '.' : ''}
      </p>
    </>
  )
  if (r.overlap) return top
  const fix = r.fixes.length ? (
    <>
      <h3>One change would {v.kind === 'none' ? 'make it possible' : 'let them talk directly'}</h3>
      <ol className='rows'>
        {r.fixes.map((f, i) => (
          <li className='rowbtn' key={i}>
            <span className='t'>
              Add {mName(f.m)} to {f.u.name}
            </span>
          </li>
        ))}
      </ol>
    </>
  ) : null
  if (v.kind === 'none') {
    const fa = [...r.F.avail].filter((m) => !av.has(m)),
      da = [...r.D.avail].filter((m) => !av.has(m))
    const why = !fa.length
      ? `${nmOf(r.F)} has no channel left to send on${blocked}.`
      : !da.length
        ? `${nmOf(r.D)} has no channel left to receive on${blocked}.`
        : `Nobody connects them today, and no chain of units with overlapping channels links them${blocked}.`
    return (
      <>
        {top}
        <Reach lg={lg} la={la} lb={lb} />
        <p className='sub'>
          {why} On the chart they are joined by a red dotted line marked &quot;no route
          possible&quot;.
        </p>
        {fix}
      </>
    )
  }
  const tabs: [Leg['ri'], ReactNode][] = [
    ...r.routes.map((x, i): [Leg['ri'], ReactNode] => [
      i,
      <>
        <b>{i ? 'Alternative' : 'Fastest today'}</b> · {plural(x.hops, 'hop')}
        {x.shadow ? (
          <>
            {' '}
            · <Warn>{plural(x.shadow, 'off-plan hop')}</Warn>
          </>
        ) : null}
      </>,
    ]),
    ...(r.clean
      ? [
          [
            'clean',
            <>
              <b>On-plan only</b> · {plural(r.clean.hops, 'hop')}
            </>,
          ] as [Leg['ri'], ReactNode],
        ]
      : []),
    ...(r.shared.length && !r.direct.length
      ? [
          [
            'direct',
            <>
              <b>Could talk directly</b> · 1 hop
            </>,
          ] as [Leg['ri'], ReactNode],
        ]
      : []),
    ...(r.relay
      ? [
          [
            'relay',
            <>
              <b>Possible relay</b> · {plural(r.relay.length - 1, 'hop')}
            </>,
          ] as [Leg['ri'], ReactNode],
        ]
      : []),
  ]
  let note: ReactNode = null
  if (v.kind === 'direct')
    note = (
      <p className='sub'>
        They have never talked, but both are set up for {andList(r.shared.map(mName))}, so one hop
        would do it.
      </p>
    )
  else if (v.kind === 'relay')
    note = (
      <p className='sub'>
        {r.routes.length ? 'Not the way it goes today.' : 'No one connects them today.'} This is the
        shortest relay the channel plan allows, unit to unit: anyone in a middle unit could pass the
        message on.
      </p>
    )
  else if (r.cleanIsFastest)
    note = (
      <p className='sub'>
        The fastest route is already on-plan: every hop is on a channel both sides are set up for.
      </p>
    )
  else if (r.routes.length && !r.clean)
    note = <p className='sub warnt'>No route exists without off-plan links.</p>
  else if (r.clean && r.routes[0])
    note = (
      <p className='sub'>
        Without off-plan links the trip takes {plural(r.clean.hops - r.routes[0].hops, 'more hop')}.
      </p>
    )
  const hand = (i: number) =>
    v.hops[i - 1] && v.hops[i] ? handoff(v.hops[i - 1].ms, v.hops[i].ms) : ''
  const { seq } = routeSegs(lg)
  const folded = seq.some((pl) => isFolded(pl, v))
  const steps: ReactNode[] = []
  if (!folded) {
    v.nodes.forEach((x, i) => {
      if (i) steps.push(<HopLi key={'h' + i} h={v.hops[i - 1]} kind={v.kind} />)
      steps.push(
        <NodeLi
          key={'n' + i}
          x={x}
          lab={i === 0 ? la : i === v.nodes.length - 1 ? lb : String(off + i)}
          relay={hand(i)}
        />
      )
    })
  } else {
    // folded at this detail level: one row per place, with the hand-over between places on each hop
    seq.forEach((pl, j) => {
      const i = pl.idx[0]
      if (j)
        steps.push(
          <HopLi
            key={'h' + j}
            h={v.hops[i - 1]}
            kind={v.kind}
            who={`${v.nodes[i - 1].name} → ${v.nodes[i].name}`}
          />
        )
      const lab = j === 0 ? la : j === seq.length - 1 ? lb : String(off + j)
      steps.push(
        isFolded(pl, v) ? (
          <PlaceLi
            key={'p' + j}
            pl={pl}
            v={v}
            lab={lab}
            extra={seq.length === 1 ? `${lb} is in here too` : ''}
          />
        ) : (
          <NodeLi key={'p' + j} x={v.nodes[i]} lab={lab} relay={hand(i)} />
        )
      )
    })
  }
  return (
    <>
      {top}
      <Reach lg={lg} la={la} lb={lb} />
      <div className='rtabs'>
        {tabs.map(([k, h]) => (
          <button
            type='button'
            key={String(k)}
            data-act='route'
            data-i={String(k)}
            aria-pressed={lg.ri === k}
            onClick={() => act.route(k)}
          >
            {h}
          </button>
        ))}
      </div>
      {note}
      <RouteStrip hops={v.hops} />
      {folded && <LevelNote seq={seq} v={v} />}
      <ol className='steps'>{steps}</ol>
      {r.shared.length ? null : fix}
    </>
  )
}

function RouteSummary({ rt }: { rt: Route }) {
  const st = routeStatus(rt),
    names = rt.stops.map((_, i) => LET[i]).join(' → ')
  const head = (
    <h3>
      Route {rNum(rt)}: {names}
    </h3>
  )
  if (st.kind === 'hidden') {
    const h = hiddenStop(rt.stops[st.at])
    return (
      <>
        {head}
        <p className='verdict'>
          Stop {LET[st.at]}, {h ? h.name : ''}, is in{' '}
          {h ? gName(h.g) : `${article(GN.one)} ${GN.one}`}, which is not on the chart.
        </p>
        <p className='sub'>
          Routes only run through the {GN.many} shown.{' '}
          {h && h.g ? (
            <button
              type='button'
              className='chip'
              data-act='gshow'
              data-g={h.g.id}
              onClick={() => act.gshow(h.g!.id)}
            >
              Show {gName(h.g)}
            </button>
          ) : null}
        </p>
      </>
    )
  }
  if (st.kind === 'unset')
    return (
      <>
        {head}
        <p className='verdict'>{rt.stops[0] ? 'Set the remaining stops.' : 'Set A to begin.'}</p>
        <p className='sub'>
          Use the dropdowns or search above, or click the chart (a unit opens a list of its people).
        </p>
      </>
    )
  const vs = rt.legs.map(routeView),
    hops = vs.reduce((k, v) => k + (v ? v.hops.length : 0), 0)
  const allowed = M.mediums.filter((_, i) => !S.trace.avoid.has(i)).map((m) => m.name)
  const using = S.trace.avoid.size ? ` with only ${andList(allowed)}` : ''
  const verdict =
    st.kind === 'traced' ? (
      <p className='verdict'>
        <span className='okt'>Traceable.</span> A message can go {names} in {plural(hops, 'hop')}
        {S.trace.avoid.size ? ', using only ' + andList(allowed) : ''}.
      </p>
    ) : st.kind === 'possible' ? (
      <p className='verdict'>
        Possible, but not traced today: leg {LET[st.at]} → {LET[st.at + 1]} needs a link nobody uses
        yet.
      </p>
    ) : (
      <p className='verdict'>
        <Warn>
          Not traceable{using}: the message{' '}
          {st.kind === 'none' && st.at ? `gets as far as ${LET[st.at]} but ` : ''}cannot reach{' '}
          {LET[(st.kind === 'none' ? st.at : 0) + 1]}.
        </Warn>
      </p>
    )
  const labels: Record<string, string> = {
    traced: 'traced',
    possible: 'possible',
    none: 'no route',
    same: 'same place',
    unset: 'not set',
  }
  // numbered like the badges on the ring: the places between the stops, counted along the legs
  const i = Math.min(rt.leg, rt.legs.length - 1),
    off = rt.legs.slice(0, i).reduce((k, lg) => k + Math.max(0, routeSegs(lg).seq.length - 2), 0)
  return (
    <>
      {head}
      {verdict}
      <WhatIfBox rt={rt} />
      {rt.legs.length > 1 && (
        <div className='legs'>
          {rt.legs.map((lg, j) => {
            const s2 = legStatus(lg)
            return (
              <button
                type='button'
                key={j}
                data-act='leg'
                data-i={j}
                aria-pressed={rt.leg === j}
                onClick={() => act.leg(j)}
              >
                <b>
                  {LET[j]} → {LET[j + 1]}
                </b>{' '}
                <span className={s2 === 'none' ? 'warnt' : s2 === 'traced' ? 'okt' : ''}>
                  {labels[s2]}
                </span>
              </button>
            )
          })}
        </div>
      )}
      {rt.legs.length > 1 && (
        <h3>
          Leg {LET[i]} → {LET[i + 1]}
        </h3>
      )}
      <RouteDetail lg={rt.legs[i]} la={LET[i]} lb={LET[i + 1]} off={off} />
      <Solve lg={rt.legs[i]} la={LET[i]} lb={LET[i + 1]} />
    </>
  )
}

/* ---------- the panel ---------- */
/** what Trace's what-if holds besides channels: entities made unavailable and links taken down, each one click to undo */
function WifChips() {
  const tr = S.trace
  if (!tr.out.size && !tr.ban.size) return null
  return (
    <div className='wif'>
      <span>Also in this what-if:</span>
      {[...tr.out].map((id) => (
        <button
          type='button'
          key={id}
          className='chip wx'
          data-act='tr-unout'
          data-id={id}
          title='Bring it back'
          onClick={() => act.trUnout(id)}
        >
          {outName(id)} unavailable <span aria-hidden='true'>×</span>
        </button>
      ))}
      {[...tr.ban].map((k) => (
        <button
          type='button'
          key={k}
          className='chip wx'
          data-act='tr-unban'
          data-k={k}
          title='Bring it back up'
          onClick={() => act.trUnban(k)}
        >
          {linkName(k)} down <span aria-hidden='true'>×</span>
        </button>
      ))}
      <button type='button' className='chip' data-act='tr-wclear' onClick={act.trWclear}>
        Clear the what-if
      </button>
    </div>
  )
}
function SimResult() {
  const all = S.trace.routes.map(routeStatus),
    sts = all.filter((x) => x.kind !== 'unset' && x.kind !== 'hidden'),
    nh = all.filter((x) => x.kind === 'hidden').length
  if (!sts.length && nh)
    return (
      <p className='simres' role='status'>
        {plural(nh, 'route')} {nh === 1 ? 'has a stop' : 'have stops'} in {article(GN.one)} {GN.one}{' '}
        not on the chart.
      </p>
    )
  if (!sts.length) return null
  const n = (k: string) => sts.filter((x) => x.kind === k).length,
    parts: ReactNode[] = []
  if (n('traced')) parts.push(<span className='okt'>{n('traced')} traceable</span>)
  if (n('possible')) parts.push(`${n('possible')} possible, not used yet`)
  if (n('none'))
    parts.push(
      <Warn>
        {n('none')} {n('none') === 1 ? 'breaks' : 'break'}
      </Warn>
    )
  if (nh) parts.push(`${nh} not on the chart`)
  return (
    <p className='simres' role='status'>
      Result for {plural(sts.length, 'route')}:{' '}
      {parts.map((p, i) => (
        <Fragment key={i}>
          {i ? ' · ' : null}
          {p}
        </Fragment>
      ))}
    </p>
  )
}
export function TracePanel() {
  const tr = S.trace,
    cur = RT()
  return (
    <>
      <h2>Trace routes</h2>
      <p className='sub'>
        A route visits its stops in order: A → B → C and on. Each leg is traced through people who
        actually talk to each other, using only the channels allowed, and the channel can change at
        every hop. The coloured tracks round the ring show the channels each unit is set up for.
      </p>
      <div className='sim'>
        <div className='simh'>
          <b>Simulation</b>
          <span>Choose the channels available, then trace.</span>
        </div>
        <div className='allow'>
          {M.mediums.map((m, i) => (
            <button
              type='button'
              key={i}
              className={'chip m' + i}
              data-act='allow'
              data-m={i}
              aria-pressed={!tr.avoid.has(i)}
              onClick={() => act.allow(i)}
              title={`${m.name}${m.range ? ' (' + m.range + ')' : ''}: ${tr.avoid.has(i) ? 'not allowed, click to allow it' : 'allowed, click to take it away'}`}
            >
              <Mk m={i} />
              {m.name}
            </button>
          ))}
          {tr.avoid.size ? (
            <button type='button' className='chip' data-act='allowall' onClick={act.allowAll}>
              Allow all
            </button>
          ) : null}
        </div>
        <WifChips />
        <label className='tog'>
          <input
            type='checkbox'
            id='sanct'
            checked={tr.sanctioned}
            onChange={(e) => act.sanctioned(e.target.checked)}
          />
          Only channels each unit is set up for (ignore off-plan traffic)
        </label>
        <SimResult />
      </div>
      {tr.routes.length > 1 && tr.routes.some((r) => !r.show) && (
        <div className='ex'>
          <button type='button' data-act='rall' onClick={act.rall}>
            Show all {tr.routes.length} routes on the chart
          </button>
        </div>
      )}
      <ol className='rlist'>
        {tr.routes.map((rt) => {
          const n = rNum(rt),
            on = rt === cur
          const head = (
            <div className='rhead'>
              <span className='rnum'>{n}</span>
              <button
                type='button'
                className='rsel'
                data-act='ractive'
                data-r={rt.id}
                aria-pressed={on}
                onClick={() => act.ractive(rt.id)}
              >
                <b>{rt.stops.map((id, i) => endName(id) || 'Set ' + LET[i]).join(' → ')}</b>
                <span>
                  <RouteLine rt={rt} />
                </span>
              </button>
              <button
                type='button'
                className='ricon'
                data-act='rshow'
                data-r={rt.id}
                aria-pressed={rt.show}
                title='Show this route on the chart'
                onClick={() => act.rshow(rt.id)}
              >
                {rt.show ? 'On chart' : 'Hidden'}
              </button>
              {tr.routes.length > 1 && (
                <button
                  type='button'
                  className='ricon'
                  data-act='ronly'
                  data-r={rt.id}
                  title='Show only this route on the chart'
                  onClick={() => act.ronly(rt.id)}
                >
                  Only
                </button>
              )}
              <button
                type='button'
                className='ricon'
                data-act='rdel'
                data-r={rt.id}
                aria-label={'Remove route ' + n}
                onClick={() => act.rdel(rt.id)}
              >
                ×
              </button>
            </div>
          )
          if (!on)
            return (
              <li className='rcard' key={rt.id}>
                {head}
              </li>
            )
          return (
            <li className='rcard on' key={rt.id}>
              {head}
              {rt.stops.map((_, i) => (
                <StopEditor key={i} rt={rt} i={i} />
              ))}
              <div className='ex'>
                {rt.stops.length < STOP_MAX && (
                  <button type='button' className='addr' data-act='addstop' onClick={act.addStop}>
                    + Add a stop
                  </button>
                )}
                <button type='button' data-act='swap' onClick={act.swap}>
                  Reverse
                </button>
                <button type='button' data-act='clear' onClick={act.clear}>
                  Clear
                </button>
              </div>
            </li>
          )
        })}
      </ol>
      <div className='ex'>
        {tr.routes.length < ROUTE_MAX ? (
          <button type='button' className='addr' data-act='radd' onClick={act.radd}>
            + Add a route
          </button>
        ) : (
          <span>Up to {ROUTE_MAX} routes at once.</span>
        )}
      </div>
      <div className='ex'>
        <span>Fill {cur ? 'route ' + rNum(cur) : 'a route'} with:</span>
        {A.examples.map((x, i) => (
          <button type='button' key={i} data-act='ex' data-i={i} onClick={() => act.ex(i)}>
            {x.label}
          </button>
        ))}
        <button type='button' data-act='ex' data-i='r' onClick={() => act.ex('r')}>
          Random pair
        </button>
      </div>
      {cur ? <RouteSummary rt={cur} /> : <p className='verdict'>Add a route to start.</p>}
    </>
  )
}
