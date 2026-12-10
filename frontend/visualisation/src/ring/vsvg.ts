/* A small SVG builder for the ring's overlays (routes, gaps, badges, the frame's marks). The overlays are worked out in
   plain functions, as OA-4 drew them with d3-selection, into a tree of elements that React then renders inside
   xyflow's viewport (VTree). Paths are measured by the browser through util.measure. */
import { createElement, type PointerEvent as RPointerEvent, type ReactNode } from 'react'

export type VHandler = (ev: RPointerEvent<Element>) => void
export interface VEl {
  tag: string
  a: Record<string, string | number>
  st?: Record<string, string>
  t?: string
  k: VEl[]
  on?: Partial<Record<'enter' | 'move' | 'leave' | 'click', VHandler>>
}

export class V {
  constructor(public el: VEl) {}
  static root(cls?: string) {
    const v = new V({ tag: 'g', a: {}, k: [] })
    if (cls) v.attr('class', cls)
    return v
  }
  append(tag: string) {
    const c: VEl = { tag, a: {}, k: [] }
    this.el.k.push(c)
    return new V(c)
  }
  attr(k: string, v: string | number | null | undefined) {
    if (v == null) delete this.el.a[k]
    else this.el.a[k] = v
    return this
  }
  style(k: string, v: string) {
    ;(this.el.st ||= {})[k] = v
    return this
  }
  text(t: string | null) {
    if (t == null) delete this.el.t
    else this.el.t = t
    return this
  }
  classed(cls: string, on: boolean) {
    const cur = String(this.el.a.class || '')
      .split(/\s+/)
      .filter(Boolean)
      .filter((c) => c !== cls)
    if (on) cur.push(cls)
    return this.attr('class', cur.join(' ') || null)
  }
  on(type: 'enter' | 'move' | 'leave' | 'click', fn: VHandler) {
    ;(this.el.on ||= {})[type] = fn
    return this
  }
  get empty() {
    return !this.el.k.length
  }
}

/* attribute names as React wants them: camelCase, except data-* and aria-* */
const camel = (k: string) =>
  k === 'class'
    ? 'className'
    : k.startsWith('data-') || k.startsWith('aria-')
      ? k
      : k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())
const styleObj = (st: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(st).map(([k, v]) => [
      k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()),
      v,
    ])
  )

/** a built element as React elements */
export function vnode(el: VEl, key?: string | number): ReactNode {
  const props: Record<string, unknown> = { key }
  for (const [k, v] of Object.entries(el.a)) props[camel(k)] = v
  if (el.st) props.style = styleObj(el.st)
  if (el.on) {
    if (el.on.enter) props.onPointerEnter = el.on.enter
    if (el.on.move) props.onPointerMove = el.on.move
    if (el.on.leave) props.onPointerLeave = el.on.leave
    if (el.on.click) props.onClick = el.on.click
  }
  const kids: ReactNode[] = el.k.map((c, i) => vnode(c, i))
  if (el.t != null) kids.unshift(el.t)
  return createElement(el.tag, props, ...kids)
}
