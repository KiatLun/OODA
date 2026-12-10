/* The balls that run along the routes, in the direction the message goes: one per route (its letter on it when there
   are several), red where a route breaks and the message is stuck. Moved by the browser frame by frame, outside React;
   a reader who asked for less motion sees them still, the stuck ones only. */
import { memo, useEffect, useRef } from 'react'
import type { Ball } from '../app/overlay'

const NS = 'http://www.w3.org/2000/svg'
export const Tokens = memo(function Tokens({
  balls,
  cx,
  cy,
}: {
  balls: Ball[]
  cx: number
  cy: number
}) {
  const ref = useRef<SVGGElement>(null)
  useEffect(() => {
    const g = ref.current
    if (!g) return
    g.replaceChildren()
    const list = balls.filter((x) => x.paths.length || x.stuck)
    if (!list.length) return
    // the routes' paths, measured where the balls run (hidden)
    const pathEl = (d: string) => {
      const p = document.createElementNS(NS, 'path')
      p.setAttribute('d', d)
      p.setAttribute('visibility', 'hidden')
      g.appendChild(p)
      return p
    }
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const tok = (x: Ball) => {
      const t = document.createElementNS(NS, 'g')
      t.setAttribute('class', 'tok' + (x.label ? ' lab' : '') + (x.act ? ' act' : ''))
      const c = document.createElementNS(NS, 'circle')
      c.setAttribute('r', x.label ? '9' : '5.5')
      t.appendChild(c)
      if (x.label) {
        const tx = document.createElementNS(NS, 'text')
        tx.textContent = x.label
        t.appendChild(tx)
      }
      g.appendChild(t)
      return t
    }
    const put = (el: SVGGElement, q: { x: number; y: number }) => {
      el.setAttribute('opacity', '1')
      el.setAttribute('transform', `translate(${q.x.toFixed(1)},${q.y.toFixed(1)})`)
    }
    for (const x of list)
      if (x.fail && (!x.paths.length || still)) {
        const t = tok(x)
        t.classList.add('fail')
        const last = x.paths[x.paths.length - 1]
        put(t, last ? last.at(last.len) : x.stuck!.at(0))
      }
    if (still) return
    const moving = list.filter((x) => x.paths.length)
    if (!moving.length) return
    const t0 = performance.now(),
      speed = 230,
      pause = 900
    const toks = moving.map((x, k) => {
      const paths = x.paths.map((p) => pathEl(p.d)),
        lens = x.paths.map((p) => p.len),
        total = lens.reduce((u, v) => u + v, 0) || 1
      return {
        el: tok(x),
        paths,
        lens,
        total,
        dur: Math.max(1400, (total / speed) * 1000),
        off: k * 450,
        fail: !!x.fail,
      }
    })
    let raf = 0
    const step = (now: number) => {
      for (const t of toks) {
        const wait = t.fail ? 1900 : pause,
          e = (now - t0 + t.off) % (t.dur + wait)
        if (e > t.dur) {
          if (!t.fail) {
            t.el.setAttribute('opacity', '0')
            continue
          }
          put(t.el, t.paths[t.paths.length - 1].getPointAtLength(t.lens[t.lens.length - 1]))
          t.el.classList.add('fail')
          continue
        }
        t.el.classList.remove('fail')
        let d = (e / t.dur) * t.total,
          i = 0
        while (i < t.lens.length - 1 && d > t.lens[i]) {
          d -= t.lens[i]
          i++
        }
        put(t.el, t.paths[i].getPointAtLength(Math.min(d, t.lens[i])))
      }
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(raf)
      g.replaceChildren()
    }
  }, [balls])
  return (
    <svg className='layer' style={{ zIndex: 7 }} aria-hidden='true'>
      <g ref={ref} transform={`translate(${cx},${cy})`} />
    </svg>
  )
})
