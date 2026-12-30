import type { AttemptRef } from '@bernard/contracts/step/attempt-ref'

export interface LiveAttempts {
  add: (ref: AttemptRef) => void
  delete: (ref: AttemptRef) => void
  /** The attempts of `ref`'s working copy that this run follows, but `ref`'s own. */
  besides: (ref: AttemptRef) => string[]
}

// Warning: the lanes of a parallel step run in one working copy at once: an attempt that starts there stops the ones
// a stopped run left, never the ones this run follows.
export function liveAttempts(): LiveAttempts {
  const copies = new Map<string, Set<string>>()
  const copyOf = ({ actorId }: AttemptRef) => {
    const key = actorId.workingCopyKey
    const known = copies.get(key)
    if (known !== undefined) {
      return known
    }
    const names = new Set<string>()
    copies.set(key, names)
    return names
  }
  return {
    add: (ref) => {
      copyOf(ref).add(ref.folder)
    },
    delete: (ref) => {
      copyOf(ref).delete(ref.folder)
    },
    besides: (ref) => [...copyOf(ref)].filter((name) => name !== ref.folder),
  }
}
