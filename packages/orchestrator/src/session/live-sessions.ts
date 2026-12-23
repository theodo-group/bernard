import { ActorRef } from '@bernard/contracts/actor-ref'
import type { StepId } from '@bernard/contracts/ids'
import type { StepRequest } from '#orchestrator/step/step.ts'

export type Strays = Map<string, StepId>

export interface LiveSessions {
  live: <T>(request: StepRequest, session: () => Promise<T>) => Promise<T>
  running: (request: StepRequest) => boolean
  quiet: (request: StepRequest, signal?: AbortSignal) => Promise<Strays>
}

interface Copy {
  live: number
  strays: Strays
  waiting: (() => void)[]
}

// Unusual pattern: the lanes of a parallel step write one working copy at once, so a path outside every scope cannot
// be traced to the lane that wrote it. A scope check that finds one waits until no session of the working copy is
// live, and every check of that quiet spell fails with the strays, the paths outside every scope, any of them found:
// each lane whose session ran since the last check is blamed.
export function liveSessions(): LiveSessions {
  const copies = new Map<string, Copy>()
  const copyOf = (request: StepRequest) => {
    const key = ActorRef.of(request).workingCopyKey
    const known = copies.get(key)
    if (known !== undefined) {
      return known
    }
    const copy: Copy = { live: 0, strays: new Map(), waiting: [] }
    copies.set(key, copy)
    return copy
  }
  return {
    live: async (request, session) => {
      const copy = copyOf(request)
      copy.live += 1
      copy.strays = new Map()
      try {
        return await session()
      } finally {
        copy.live -= 1
        if (copy.live === 0) {
          const waiting = copy.waiting
          copy.waiting = []
          for (const release of waiting) {
            release()
          }
        }
      }
    },
    running: (request) => copyOf(request).live > 0,
    quiet: (request, signal) => {
      const copy = copyOf(request)
      if (copy.live === 0) {
        return Promise.resolve(copy.strays)
      }
      return new Promise((resolve, reject) => {
        const abort = () => reject(signal?.reason)
        signal?.addEventListener('abort', abort, { once: true })
        copy.waiting.push(() => {
          signal?.removeEventListener('abort', abort)
          resolve(copy.strays)
        })
      })
    },
  }
}
