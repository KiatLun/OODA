/* Small pieces the panels share: a channel's colour key, the mix of channels in some traffic, a red warning, and a
   frame's title and Copy as text button. The channel colours come from the .m<i> classes (App's channel styles), which
   set --mc. */
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

/** a channel's colour key */
export const Mk = ({ m, cls = 'lk' }: { m: number; cls?: string }) => (
  <span className={`${cls} m${m}`} />
)

/** the share of each channel in some traffic, as one bar */
export function MixBar({ byM, total }: { byM: ArrayLike<number>; total: number }) {
  return (
    <span className='mix'>
      {Array.from(byM, (v, i) =>
        v ? <i key={i} className={'m' + i} style={{ flex: +(v / total).toFixed(4) }} /> : null
      )}
    </span>
  )
}

export const Warn = ({ children }: { children: ReactNode }) => (
  <span className='warnt'>{children}</span>
)

/** items joined as "a, b and c" (or "or"), each one a node */
export function joinNodes(items: ReactNode[], last = ' and '): ReactNode {
  return items.map((it, i) => (
    <Fragment key={i}>
      {i ? (i === items.length - 1 ? last : ', ') : null}
      {it}
    </Fragment>
  ))
}

/** a frame's title: typed into freely (the page does not draw it again on each key), and set from the state when a
 * new frame or an example comes in */
export function FrameTitle({
  id,
  title,
  onTitle,
}: {
  id: string
  title: string
  onTitle: (t: string) => void
}) {
  const ref = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (el && document.activeElement !== el && el.value !== title) el.value = title
  }, [title])
  return (
    <>
      <label className='sr' htmlFor={id}>
        Frame title
      </label>
      <input
        ref={ref}
        id={id}
        className='oo-title'
        type='text'
        defaultValue={title}
        maxLength={120}
        spellCheck={false}
        onInput={(ev) => onTitle(ev.currentTarget.value)}
      />
    </>
  )
}

/** Copy as text: says Copied for a moment when the text is on the clipboard */
export function CopyBtn({ name, copy }: { name: string; copy: () => Promise<boolean> }) {
  const [done, setDone] = useState(false)
  useEffect(() => {
    if (!done) return
    const t = setTimeout(() => setDone(false), 1500)
    return () => clearTimeout(t)
  }, [done])
  return (
    <button
      type='button'
      data-act={name}
      onClick={async () => {
        if (await copy()) setDone(true)
      }}
    >
      {done ? 'Copied' : 'Copy as text'}
    </button>
  )
}
