/* The Frame tab's panel: which frame to build, a DADR frame (how information gets from stage to stage: Ooda.tsx) or a
   Structure frame (part of the reporting structure: Structure.tsx), each kept as it was left. Both are worked out on
   the whole organisation, so neither the Detail level nor the Services filter applies in this tab. */
import { setFrameKind } from '../app/actions'
import { ooCount } from '../app/ooda'
import { S } from '../app/state'
import type { FrameKind } from '../app/types'
import { OodaPanel } from './Ooda'
import { OrgFramePanel } from './Structure'

const KINDS: [FrameKind, string, string][] = [
  [
    'dadr',
    'DADR frame',
    'Detect, Assess, Decide, Respond: how information gets from each stage to the next, on the ring and the board',
  ],
  [
    'structure',
    'Structure frame',
    'Part of the reporting structure: what you put on it, under the formations above it, on a chart',
  ],
]

export function FramePanel() {
  const n: Record<FrameKind, number> = { dadr: ooCount(), structure: S.org.only.size }
  return (
    <>
      <div className='seg fkind' id='fkind' role='group' aria-label='Kind of frame'>
        {KINDS.map(([k, label, hint]) => (
          <button
            type='button'
            key={k}
            data-fkind={k}
            aria-pressed={S.fkind === k}
            title={hint}
            onClick={() => setFrameKind(k)}
          >
            {label}
            <span className='c'>{n[k] ? ' ' + n[k] : ''}</span>
          </button>
        ))}
      </div>
      {S.fkind === 'structure' ? <OrgFramePanel /> : <OodaPanel />}
    </>
  )
}
