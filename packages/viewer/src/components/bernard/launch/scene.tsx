import { type ReactNode, useState } from 'react'
import { Claw } from './claw.tsx'
import { Shell } from './shell.tsx'
import { type Stretch, Winding } from './winding.tsx'

type Standing = 'running' | 'failed' | 'started'

function standingOf(steps: Stretch[]): Standing {
  if (steps.some(({ tone }) => tone === 'danger')) {
    return 'failed'
  }
  return steps.every(({ tone }) => tone === 'success') ? 'started' : 'running'
}

/** On a failure, he stays inside: his whole face shows above, with what went wrong. */
const EYES = { running: 'out', failed: 'inside', started: 'glad' } as const

const ARM: Record<Standing, { path: string; claw: string }> = {
  running: { path: 'M48 50 L33 57 L18 50', claw: 'translate(1 24) rotate(-14 12 14)' },
  failed: { path: 'M48 50 L35 57 L20 55', claw: 'translate(1 37) rotate(-62 12 14)' },
  started: { path: 'M48 48 L32 48 L17 38', claw: 'translate(1 11) rotate(-14 12 14)' },
}

/** While a run starts, his claw catches each step it finishes and stores it in his shell, which winds by as much. */
export function LaunchScene({ steps, children }: { steps: Stretch[]; children: ReactNode }) {
  const done = steps.filter(({ tone }) => tone === 'success').length
  const [doneAtFirst] = useState(done)
  const standing = standingOf(steps)
  const caught = standing === 'running' && done > doneAtFirst
  return (
    <div className="flex flex-col gap-5">
      <svg aria-hidden="true" className="bernard-launch" data-standing={standing} viewBox="-2 -8 94 70">
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d={ARM[standing].path} stroke="var(--launch-ink)" strokeWidth="7" />
          <path d={ARM[standing].path} stroke="var(--bernard-coral)" strokeWidth="3" />
        </g>
        <g transform="translate(28 0)">
          <Shell eyes={EYES[standing]} running={standing === 'running'}>
            <Winding steps={steps} />
          </Shell>
        </g>
        <g transform={ARM[standing].claw}>
          <Claw act={standing === 'started' ? 'keep' : caught ? 'store' : 'wait'} key={done} />
        </g>
      </svg>
      {children}
    </div>
  )
}
