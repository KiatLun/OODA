/* The search box: any part of a name, unit or role, over the whole organisation (search() in app/load.ts), with its
   hits in a list under it. The arrow keys move through the hits, Enter picks one, Escape closes the list (and only
   the list: the page's own Escape waits for the next one). Picking someone whose service is off the chart puts the
   service back first. The box empties once a hit is picked, or when it loses the focus. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { hiddenId, search, showGroupOf } from '../app/load'
import { GN } from '../app/state'

export interface ComboProps {
  id: string
  /** what the box is for, for screen readers */
  label?: string
  placeholder?: string
  type?: 'search' | 'text'
  /** data-* attributes for the input (the UI tests find the stop and stage boxes by them) */
  data?: Record<`data-${string}`, string>
  onChoose: (id: string) => void
  /** take the focus away once a hit is picked (the header's search) */
  blurOnChoose?: boolean
  className?: string
}

export function Combo({
  id,
  label,
  placeholder,
  type = 'search',
  data,
  onChoose,
  blurOnChoose = false,
  className = 'cb',
}: ComboProps) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState(0)
  const inp = useRef<HTMLInputElement>(null),
    blurT = useRef(0)
  const lb = id + '-lb',
    shown = open && !!q.trim()
  const items = useMemo(() => (shown ? search(q) : []), [shown, q])
  useEffect(() => () => clearTimeout(blurT.current), [])
  // the hit the arrows are on stays in view
  useEffect(() => {
    if (shown && items.length)
      document.getElementById(`${lb}-${at}`)?.scrollIntoView({ block: 'nearest' })
  }, [shown, items, at, lb])

  const close = () => setOpen(false)
  const choose = (i: number) => {
    const it = items[i]
    if (!it) return
    close()
    setQ('')
    setAt(0)
    if (blurOnChoose) inp.current?.blur()
    if (hiddenId(it.id)) showGroupOf(it.id)
    onChoose(it.id)
  }
  const onKeyDown = (ev: React.KeyboardEvent<HTMLInputElement>) => {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault()
      const list = shown ? items : search(q)
      setOpen(true)
      if (!list.length) return
      setAt((a) => (a + (ev.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length)
    } else if (ev.key === 'Enter') {
      if (shown && items.length) {
        ev.preventDefault()
        choose(at)
      }
    } else if (ev.key === 'Escape') {
      if (shown) {
        close()
        ev.stopPropagation()
      }
    }
  }

  return (
    <div className={className}>
      {label && (
        <label htmlFor={id} className='sr'>
          {label}
        </label>
      )}
      <input
        ref={inp}
        id={id}
        type={type}
        placeholder={placeholder}
        autoComplete='off'
        spellCheck={false}
        {...data}
        role='combobox'
        aria-controls={lb}
        aria-expanded={shown}
        aria-autocomplete='list'
        aria-activedescendant={shown && items.length ? `${lb}-${at}` : undefined}
        value={q}
        onChange={(ev) => {
          setQ(ev.target.value)
          setAt(0)
          setOpen(true)
        }}
        onFocus={(ev) => {
          clearTimeout(blurT.current)
          ev.target.select()
        }}
        onBlur={() => {
          clearTimeout(blurT.current)
          blurT.current = window.setTimeout(() => {
            close()
            setQ('')
            setAt(0)
          }, 150)
        }}
        onKeyDown={onKeyDown}
      />
      <ul className='lbx' id={lb} role='listbox' hidden={!shown} aria-label={label || placeholder}>
        {shown &&
          (items.length ? (
            items.map((it, i) => (
              <li
                key={it.id}
                role='option'
                id={`${lb}-${i}`}
                data-i={i}
                aria-selected={i === at}
                onMouseDown={(ev) => {
                  ev.preventDefault()
                  choose(i)
                }}
              >
                <b>{it.name}</b>
                <span>
                  {it.sub}
                  {hiddenId(it.id) && (
                    <>
                      {' '}
                      · <em>not on the chart, picking it adds its {GN.one}</em>
                    </>
                  )}
                </span>
              </li>
            ))
          ) : (
            <li className='none'>No match. Try part of a name, a unit or a role.</li>
          ))}
      </ul>
    </div>
  )
}
