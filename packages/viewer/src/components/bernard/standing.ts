import type { Tone } from '#viewer/src/components/tone.ts'

export interface ProgressStep {
  name: string
  /** None for a step not started. */
  tone: Tone | undefined
  current: boolean
}

export interface Progress {
  of: 'steps' | 'tickets'
  steps: ProgressStep[]
}

const isCurrent = ({ current }: ProgressStep) => current
const isToned = (tone: Tone) => (step: ProgressStep) => step.tone === tone

/**
 * The step Bernard stands at: the one under way, then a human awaited, a failure, what a stopped run left. Tickets run
 * side by side, so there a human awaited comes first. Nowhere once all is done.
 */
export function standingAt({ of, steps }: Progress): ProgressStep | undefined {
  return (
    (of === 'tickets' ? steps.find(isToned('warning')) : undefined) ??
    steps.find(isCurrent) ??
    steps.find(isToned('warning')) ??
    steps.find(isToned('danger')) ??
    steps.find(isToned('default'))
  )
}
