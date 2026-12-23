import { ActorRef } from '@bernard/contracts/actor-ref'
import type { StepRequest } from '@bernard/orchestrator/step/step'

type At = Pick<StepRequest, 'feature' | 'ticket' | 'step' | 'attempt'>

export interface LiveAttempts {
  add: (at: At) => void
  delete: (at: At) => void
  /** The attempts of `at`'s working copy that this run follows, but `at`'s own. */
  besides: (at: At) => string[]
}

const attemptName = ({ step, attempt }: Pick<At, 'step' | 'attempt'>) => `${step}-${attempt}`

// Warning: the lanes of a parallel step run in one working copy at once: an attempt that starts there stops the ones
// a stopped run left, never the ones this run follows.
export function liveAttempts(): LiveAttempts {
  const copies = new Map<string, Set<string>>()
  const copyOf = (at: At) => {
    const key = ActorRef.of(at).workingCopyKey
    const known = copies.get(key)
    if (known !== undefined) {
      return known
    }
    const names = new Set<string>()
    copies.set(key, names)
    return names
  }
  return {
    add: (at) => {
      copyOf(at).add(attemptName(at))
    },
    delete: (at) => {
      copyOf(at).delete(attemptName(at))
    },
    besides: (at) => [...copyOf(at)].filter((name) => name !== attemptName(at)),
  }
}
