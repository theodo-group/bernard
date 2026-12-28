import type { ReactNode } from 'react'
import { Peek, type Peeking } from '#viewer/src/components/bernard/peek.tsx'
import { type Progress, standingAt } from '#viewer/src/components/bernard/standing.ts'
import type { Tone } from '#viewer/src/components/tone.ts'

const MOOD: Record<Exclude<Tone, 'success'>, Peeking> = {
  accent: 'fired-up',
  warning: 'impatient',
  danger: 'crying',
  default: 'asleep',
}

/** A run's marks in a row, each 24px wide, Bernard peeking from behind the one that matters. */
export function ProgressDots({ of, steps, children }: Progress & { children: ReactNode }) {
  const step = standingAt({ of, steps })
  const share = step === undefined || steps.length < 2 ? 1 : steps.indexOf(step) / (steps.length - 1)
  return (
    <div className="relative -my-[5px] w-fit">
      <div className="flex items-center">{children}</div>
      {step?.tone !== undefined && step.tone !== 'success' && (
        <span aria-hidden className="bernard-rail" style={{ transform: `translateX(${(share - 1) * 100}%)` }}>
          <Peek className="absolute right-[-13px] bottom-0 h-4 w-[26px]" mood={MOOD[step.tone]} />
        </span>
      )}
    </div>
  )
}
