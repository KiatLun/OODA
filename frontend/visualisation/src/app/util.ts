/* Small helpers the page shares: numbers and words (en-US, rounded), geometry round the ring, and text measuring. */
import type { Link, Person, Ref } from '../core/types'
import type { RestRef } from './types'

export const TAU = Math.PI * 2
const NF = new Intl.NumberFormat('en-US')
export const fmt = (n: number) => NF.format(Math.round(n))
export const plural = (n: number, one: string, many?: string) =>
  fmt(n) + ' ' + (n === 1 ? one : many || one + 's')
export const pctTxt = (a: number, b: number) => {
  if (!b) return '0%'
  const v = (100 * a) / b
  return (v > 0 && v < 1 ? v.toFixed(1) : String(Math.round(v))) + '%'
}
/** a point at radius r and angle a (clockwise from 12 o'clock), relative to the ring's centre */
export const pt = (r: number, a: number): [number, number] => [r * Math.sin(a), -r * Math.cos(a)]
export const other = (L: Link, p: Person) => (L.a === p ? L.b : L.a)
export const pairKey = (L: Link) => L.a.id + '|' + L.b.id
export const andList = (a: string[]) =>
  a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]
export const TYPE: Record<string, string> = {
  group: 'Group',
  company: 'Company',
  department: 'Department',
  subdepartment: 'Sub-department',
  team: 'Team',
  hq: 'HQ',
  service: 'Service',
  force: 'Force',
}
export const typeName = (e: Ref | RestRef) =>
  e.kind === 'person'
    ? 'Person'
    : e.kind === 'rest'
      ? 'Unit'
      : TYPE[e.type] ||
        (e.tl
          ? e.tl[0].toUpperCase() + e.tl.slice(1)
          : e.type
            ? e.type[0].toUpperCase() + e.type.slice(1)
            : 'Unit')

let cv: CanvasRenderingContext2D | null = null
/** the width of a line of text in Inter, in px */
export const textW = (s: string, px = 13, w = 400) => {
  if (!cv) cv = document.createElement('canvas').getContext('2d')
  if (!cv) return s.length * px * 0.55
  cv.font = w + ' ' + px + 'px Inter, system-ui, -apple-system, "Segoe UI", sans-serif'
  return cv.measureText(s).width
}
/** the text cut short with … to fit max px */
export const fitText = (s: string, max: number, px = 13, w = 400) => {
  if (textW(s, px, w) <= max) return s
  let lo = 0,
    hi = s.length
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (textW(s.slice(0, mid) + '…', px, w) <= max) lo = mid
    else hi = mid - 1
  }
  return lo > 1 ? s.slice(0, lo).trimEnd() + '…' : ''
}

let mp: SVGPathElement | null = null,
  mpD = ''
/** a path's length and points, measured by the browser (the overlays place labels and balls along routes) */
export function measure(d: string) {
  if (!mp) {
    const NS = 'http://www.w3.org/2000/svg',
      s = document.createElementNS(NS, 'svg')
    s.setAttribute('width', '0')
    s.setAttribute('height', '0')
    s.setAttribute('aria-hidden', 'true')
    s.style.cssText = 'position:absolute;left:-9999px;top:-9999px;visibility:hidden'
    mp = document.createElementNS(NS, 'path')
    s.appendChild(mp)
    document.body.appendChild(s)
  }
  const use = () => {
    if (mpD !== d) {
      mp!.setAttribute('d', d)
      mpD = d
    }
    return mp!
  }
  const len = use().getTotalLength()
  return {
    d,
    len,
    at: (l: number) => {
      const q = use().getPointAtLength(l)
      return { x: q.x, y: q.y }
    },
  }
}
export type Measured = ReturnType<typeof measure>
