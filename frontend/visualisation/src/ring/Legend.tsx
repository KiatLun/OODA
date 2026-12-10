/* The legend: the channels, each in its colour, with its share of the traffic (none in Trace and the Frame, which colour
   each hop by its channel). Click one to show all of its traffic. Nothing else: what a lens draws besides (a route, a
   gap, a DADR stage) is explained in its panel. It floats on the ring whenever the ring has the room, and folds away to
   one button; its box is measured so the ring keeps clear of it. Open or folded as last chosen (localStorage
   "oa4-legend"); until then, open when the ring pane is wide. */
import { useLayoutEffect, useRef } from 'react'
import { create } from 'zustand'
import { act } from '../app/actions'
import { computeScene, relight } from '../app/scene'
import { A, LEGEND_BOX, M, S, bump, setLegendBox, useApp } from '../app/state'
import { pctTxt } from '../app/util'

const usePref = create<{ pref: string | null }>(() => {
  try {
    return { pref: localStorage.getItem('oa4-legend') }
  } catch {
    return { pref: null }
  }
})
const setPref = (open: boolean) => {
  const pref = open ? 'open' : 'closed'
  try {
    localStorage.setItem('oa4-legend', pref)
  } catch {
    /* the choice holds for this visit */
  }
  usePref.setState({ pref })
}
export function Legend({ over }: { over: boolean }) {
  useApp((s) => s.v)
  const pref = usePref((s) => s.pref),
    ref = useRef<HTMLDivElement>(null)
  const open = pref ? pref === 'open' : (document.getElementById('stage')?.clientWidth || 0) >= 720
  // the ring keeps clear of the legend's box: measured once drawn, and the ring worked out again when it moved
  useLayoutEffect(() => {
    const el = ref.current,
      fig = el?.parentElement
    if (!el || !fig) return
    const r = el.getBoundingClientRect(),
      f = fig.getBoundingClientRect()
    const box = over
      ? { over: true, right: r.right - f.left, bottom: r.bottom - f.top }
      : { over: false, right: 0, bottom: 0 }
    const was = LEGEND_BOX
    if (
      was &&
      was.over === box.over &&
      Math.abs(was.right - box.right) < 1 &&
      Math.abs(was.bottom - box.bottom) < 1
    )
      return
    setLegendBox(box)
    if (M) {
      computeScene()
      bump()
    }
  })
  if (!M)
    return (
      <div className={'legend' + (over ? ' over' : '')} id='legend' aria-label='Legend' ref={ref} />
    )
  const cls = 'legend' + (over ? ' over' : '') + (open ? '' : ' shut')
  if (!open)
    return (
      <div className={cls} id='legend' aria-label='Legend' ref={ref}>
        <button
          type='button'
          className='lg-open'
          aria-expanded='false'
          title='Show the legend'
          onClick={() => setPref(true)}
        >
          Legend
        </button>
      </div>
    )
  const t = A.total.msgs,
    hops = S.lens === 'trace' || S.lens === 'ooda'
  return (
    <div className={cls} id='legend' aria-label='Legend' ref={ref}>
      <button
        type='button'
        className='lg-close'
        aria-label='Hide the legend'
        title='Hide the legend'
        onClick={() => setPref(false)}
      >
        ×
      </button>
      {M.mediums.map((m, i) => (
        <button
          type='button'
          key={i}
          className={'lgi m' + i}
          data-m={i}
          aria-pressed={S.lit.has(i)}
          title={`${m.name}${m.range ? ' (' + m.range + ')' : ''}: ${pctTxt(A.cov[i].msgs, t)} of all traffic. Click to show all of its traffic.`}
          onClick={() => {
            act.legendPick(i)
            relight()
          }}
        >
          <span className='sw' />
          <span>
            {m.name}
            {m.range && (
              <>
                {' '}
                <span className='lr'>{m.range}</span>
              </>
            )}
          </span>
          <span className='lv'>{hops ? '' : pctTxt(A.cov[i].msgs, t)}</span>
        </button>
      ))}
    </div>
  )
}
