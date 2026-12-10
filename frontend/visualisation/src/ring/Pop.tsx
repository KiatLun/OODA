/* Trace's popup for a unit clicked on the ring: set the stop to all of it, to one of its people, or go down a level. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { LET } from '../app/consts'
import { closePop, setStop } from '../app/actions'
import { M, usePop } from '../app/state'
import { plural, typeName } from '../app/util'

export function Pop() {
  const pop = usePop((s) => s.pop)
  const [q, setQ] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    setQ('')
  }, [pop?.ent])
  // a click anywhere else closes it
  useEffect(() => {
    if (!pop) return
    const down = (ev: PointerEvent) => {
      if (ref.current && !ref.current.contains(ev.target as Node)) closePop()
    }
    document.addEventListener('pointerdown', down)
    return () => document.removeEventListener('pointerdown', down)
  }, [pop])
  // next to the click, inside the ring's box; the filter (or "All of") gets the focus
  useLayoutEffect(() => {
    const el = ref.current,
      fig = el?.parentElement
    if (!el || !fig || !pop) return
    const fr = fig.getBoundingClientRect(),
      pw = el.offsetWidth,
      ph = el.offsetHeight
    let x = pop.x - fr.left + 14,
      y = pop.y - fr.top - 24
    if (x + pw > fr.width - 8) x = pop.x - fr.left - pw - 14
    x = Math.max(8, Math.min(x, fr.width - pw - 8))
    y = Math.max(8, Math.min(y, fr.height - ph - 8))
    el.style.transform = `translate(${x}px,${y}px)`
    el.querySelector<HTMLElement>('input.pq, button.all')?.focus()
  }, [pop])
  if (!pop) return null
  const { w, ent } = pop,
    ab = LET[w],
    low = q.toLowerCase()
  const people = ent.isUnit ? [...ent.people].sort((a, b) => a.name.localeCompare(b.name)) : []
  const units = ent.isUnit ? [] : ent.kids.filter((k) => k.nPeople)
  const n = people.length + units.length,
    keep = (s: string) => !low || s.toLowerCase().includes(low)
  return (
    <div className='pop' id='pop' ref={ref}>
      <h4>
        <span className='abdot'>{ab}</span>Set {ab} to
      </h4>
      <button type='button' className='all' onClick={() => setStop(w, ent.id)}>
        All of {ent.name}
        <span>
          {typeName(ent)} · {plural(ent.nPeople, 'person', 'people')}
        </span>
      </button>
      {n > 10 && (
        <input
          type='search'
          className='pq'
          placeholder={`Filter ${n} ${ent.isUnit ? 'people' : 'units'}`}
          aria-label='Filter'
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      )}
      <div className='pl'>
        {people
          .filter((p) => keep(p.name + ' ' + (p.role || '')))
          .map((p) => (
            <button type='button' key={p.id} onClick={() => setStop(w, p.id)}>
              {p.name}
              <span>
                {(p.role || 'Person') + (p.adj.length ? '' : ' · no recorded communication')}
              </span>
            </button>
          ))}
        {units
          .filter((u) => keep(u.name))
          .map((u) => (
            <button
              type='button'
              key={u.id}
              onClick={() => usePop.setState({ pop: { ...pop, ent: M.ents.get(u.id)! } })}
            >
              {u.name} ›
              <span>
                {typeName(u)} · {plural(u.nPeople, 'person', 'people')}
              </span>
            </button>
          ))}
      </div>
    </div>
  )
}
