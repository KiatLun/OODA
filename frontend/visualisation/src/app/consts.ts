/* Fixed numbers and names the page uses everywhere. */
import type { ProOptions } from '@xyflow/react'

/** Trace: routes at once, stops on a route, and the letters the stops go by */
export const ROUTE_MAX = 6,
  STOP_MAX = 8,
  LET = 'ABCDEFGH'
/** the gaps drawn on the ring at once (as dotted lines) before only the one picked is drawn */
export const GAP_LINES = 12
/** the DADR stages */
export const OO = ['Detect', 'Assess', 'Decide', 'Respond'] as const
export const SEV_LBL = {
  critical: 'Critical',
  serious: 'Serious',
  warning: 'Warning',
  info: 'Note',
  good: 'Good',
} as const

/** xyflow's attribution in the corner of each chart is hidden. xyflow is MIT-licensed, so that is allowed; its makers
    ask those who hide it to support their work with a React Flow Pro subscription (https://reactflow.dev/remove-attribution) */
export const FLOW_PRO: ProOptions = { hideAttribution: true }
