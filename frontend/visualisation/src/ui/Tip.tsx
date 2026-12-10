/* The tooltip: lines of text (never markup), next to the pointer and kept inside the box it shows in (the ring's fig,
   or the DADR board). */
import { useLayoutEffect, useRef } from 'react'
import { useTip } from '../app/state'

export function Tip({
  at,
  cls = 'tip',
  gap = 14,
  pad = 6,
}: {
  at: 'fig' | 'board'
  cls?: string
  gap?: number
  pad?: number
}) {
  const lines = useTip((s) => (s.at === at ? s.lines : null)),
    x = useTip((s) => s.x),
    y = useTip((s) => s.y)
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current,
      box = el?.parentElement
    if (!el || !box) return
    const r = box.getBoundingClientRect(),
      w = el.offsetWidth,
      h = el.offsetHeight
    let px = x - r.left + gap,
      py = y - r.top + gap
    if (px + w > r.width - pad) px = Math.max(pad, x - r.left - w - gap)
    if (py + h > r.height - pad)
      py = at === 'fig' ? Math.max(pad, r.height - h - pad) : Math.max(pad - 2, y - r.top - h - gap)
    el.style.transform = `translate(${px.toFixed(0)}px,${py.toFixed(0)}px)`
  })
  if (!lines) return null
  return (
    <div className={cls} ref={ref} role='tooltip'>
      {lines.map((l, i) =>
        l.tag === 'strong' ? (
          <strong key={i}>{l.text}</strong>
        ) : (
          <div key={i} className={l.cls}>
            {l.text}
          </div>
        )
      )}
    </div>
  )
}
