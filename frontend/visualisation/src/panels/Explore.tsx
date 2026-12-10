/* The Explore lens has no panel: the ring takes the whole tab. What is picked on it (a click, the search, a row of
   the card) gets its details in a card over the ring's right side, or under the ring on a phone: its traffic by
   channel and who it talks with most. The DADR frame is built in the Frame tab. */
import { useLayoutEffect, useRef } from 'react'
import { act } from '../app/actions'
import { gapLoc } from '../app/gaps'
import { crumbs, refOf } from '../app/groups'
import { A, M, S, T } from '../app/state'
import { leafOf, nm, ownPlace, realRef } from '../app/tree'
import { fmt, other, plural, typeName } from '../app/util'
import type { Entity, Person, Ref } from '../core/types'
import type { GapItem, TNode } from '../app/types'
import { GapRow } from './Gaps'
import { MixBar, Mk } from './bits'

const SelBtn = ({ id, children }: { id: string; children: React.ReactNode }) => (
  <li>
    <button type='button' data-act='sel' data-id={id} onClick={() => act.sel(id)}>
      {children}
    </button>
  </li>
)

/* ---------- a person or unit ---------- */
function Inspector({ x }: { x: Ref }) {
  const mine = new Set<Person>(x.kind === 'person' ? [x] : x.units.flatMap((u) => u.people))
  const byM = new Float64Array(M.K),
    partners = new Map<TNode, { n: TNode; msgs: number; byM: Float64Array }>()
  let ext = 0,
    int = 0
  for (const p of mine)
    for (const L of p.adj) {
      const o = other(L, p)
      if (mine.has(o)) {
        if (L.a === p) {
          int += L.count
          byM[L.m] += L.count
        }
        continue
      }
      ext += L.count
      byM[L.m] += L.count
      const lf = leafOf(o),
        q = partners.get(lf) || { n: lf, msgs: 0, byM: new Float64Array(M.K) }
      q.msgs += L.count
      q.byM[L.m] += L.count
      partners.set(lf, q)
    }
  const tot = ext + int
  const top = [...partners.values()].sort((a, b) => b.msgs - a.msgs).slice(0, 8)
  // the gaps that involve it
  const involving = (map: Map<Entity, GapItem[]>, pmap?: Map<Person, GapItem[]>) => [
    ...new Set(
      x.kind === 'person'
        ? ((pmap && pmap.get(x)) || []).concat(map.get(x.unit) || [])
        : x.isUnit
          ? map.get(x) || []
          : x.units.flatMap((u) => map.get(u) || [])
    ),
  ]
  const fl = involving(A.flags, A.pflags)
  const jump = (g: GapItem, i: number) => {
    const at = gapLoc(g)
    return at ? (
      <li key={i}>
        <button
          type='button'
          data-act='gapjump'
          data-c={at.c}
          data-gi={at.i}
          onClick={() => act.gapjump(at.c, at.i)}
        >
          <GapRow g={g} />
        </button>
      </li>
    ) : null
  }
  const canOpen = x.kind !== 'person' && (x.kids.length > 0 || x.people.length > 0),
    opened = canOpen && !!T.vis.get(x.id)?.kids
  return (
    <>
      <div className='crumbs'>{crumbs(x)}</div>
      <h2>{x.name}</h2>
      <p className='sub'>
        {x.kind === 'person'
          ? (x.role || 'Person') + ' · ' + x.unit.name
          : typeName(x) +
            ' · ' +
            plural(x.nPeople, 'person', 'people') +
            (x.isUnit ? '' : ' in ' + plural(x.units.length, 'unit'))}
      </p>
      <h3>Traffic by channel</h3>
      {byM.some((v) => v > 0) ? (
        M.mediums.map((m, i) =>
          byM[i] ? (
            <div className={'mrow m' + i} key={i}>
              <Mk m={i} />
              <span>{m.name}</span>
              <span className='num'>{fmt(byM[i])}</span>
              <span className='mb'>
                <i style={{ width: ((100 * byM[i]) / tot).toFixed(1) + '%' }} />
              </span>
            </div>
          ) : null
        )
      ) : (
        <p className='empty'>No recorded communication.</p>
      )}
      <p className='sub'>
        {x.kind === 'person'
          ? `${plural(ext, 'message')} with ${plural(new Set(x.adj.map((L) => other(L, x))).size, 'person', 'people')}.`
          : `${fmt(ext)} messages go outside this ${typeName(x).toLowerCase()}, ${fmt(int)} stay inside.`}
      </p>
      <h3>Talks most with</h3>
      <ol className='rows'>
        {top.length ? (
          top.map((q) => {
            const id = realRef(q.n.ref).id
            return (
              <SelBtn id={id} key={q.n.id}>
                <span className='t'>{nm(q.n.ref)}</span>
                <span className='num'>{fmt(q.msgs)}</span>
                <MixBar byM={q.byM} total={q.msgs} />
              </SelBtn>
            )
          })
        ) : (
          <li className='empty'>Nobody outside.</li>
        )}
      </ol>
      {fl.length > 0 && (
        <>
          <h3>Gaps involving it</h3>
          <p className='sub'>Parts of the organisation it cannot reach at all.</p>
          <ol className='rows'>{fl.slice(0, 6).map(jump)}</ol>
        </>
      )}
      <div className='acts'>
        <button type='button' data-act='from' data-id={x.id} onClick={() => act.from(x.id)}>
          Trace from here
        </button>
        <button type='button' data-act='to' data-id={x.id} onClick={() => act.to(x.id)}>
          Trace to here
        </button>
        {!ownPlace(x) && (
          <button
            type='button'
            data-act='opento'
            data-id={x.id}
            title='Opens the places that hold it, in every tab, until you change the Detail level'
            onClick={() => act.opento(x.id)}
          >
            Show it on the ring
          </button>
        )}
        {canOpen && (
          <button
            type='button'
            data-act={opened ? 'fold' : 'open'}
            data-id={x.id}
            onClick={() => (opened ? act.fold(x.id) : act.open(x.id))}
          >
            {opened ? 'Fold into one node' : x.isUnit ? 'Show its people' : 'Open it'}
          </button>
        )}
      </div>
    </>
  )
}

/* ---------- the card ---------- */
/** what is picked, in a card over the ring's right side (under the ring on a phone). × or Esc closes it, as does a
 * second click on the same place */
export function Details({ over }: { over: boolean }) {
  const ref = useRef<HTMLElement>(null),
    x = refOf(S.sel)
  // each new pick starts at the top of the card
  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = 0
  }, [x])
  if (!x) return null
  return (
    <section
      className={'panel xcard' + (over ? ' over' : '')}
      id='xcard'
      aria-label={'Details of ' + x.name}
      aria-live='polite'
      ref={ref}
    >
      <button
        type='button'
        className='xc-close'
        data-act='clearsel'
        aria-label='Close the details'
        title='Close (Esc)'
        onClick={act.clearsel}
      >
        ×
      </button>
      <Inspector x={x} />
    </section>
  )
}
