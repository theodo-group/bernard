import { ActorRef } from '@bernard/contracts/actor-ref'
import type { StepRequest } from '@bernard/orchestrator/step/step'
import type { Runner } from './runner.ts'

/** The runner, counting what it is working on, so a run that waits on nothing but a human can tell. */
export function tracked(runner: Runner): Runner & {
  busy: () => boolean
  changingWorkingCopy: () => boolean
  stepping: () => string[]
  holding: <R>(owners: string[], work: () => Promise<R>) => Promise<R>
  counted: <A extends unknown[], R>(work: (...args: A) => Promise<R>) => (...args: A) => Promise<R>
} {
  let working = 0
  let copying = 0
  const steps = new Map<string, number>()
  const held = new Map<string, Promise<void>>()
  const trackStep =
    <A extends [StepRequest, ...unknown[]], R>(work: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      const owner = ActorRef.of(args[0]).name
      steps.set(owner, (steps.get(owner) ?? 0) + 1)
      try {
        await held.get(owner)
        return await work(...args)
      } finally {
        const left = (steps.get(owner) ?? 1) - 1
        if (left === 0) {
          steps.delete(owner)
        } else {
          steps.set(owner, left)
        }
      }
    }
  const track =
    <A extends unknown[], R>(work: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      working += 1
      try {
        return await work(...args)
      } finally {
        working -= 1
      }
    }
  const trackCopy =
    <A extends unknown[], R>(work: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      copying += 1
      try {
        return await track(work)(...args)
      } finally {
        copying -= 1
      }
    }
  const { workingCopy } = runner
  return {
    prepare: runner.prepare,
    run: trackStep(track(runner.run)),
    rejoin: trackStep(track(runner.rejoin)),
    release: track(runner.release),
    park: track(runner.park),
    releaseFeature: track(runner.releaseFeature),
    parkFeature: track(runner.parkFeature),
    packFiles: track(runner.packFiles),
    placeFile: track(runner.placeFile),
    publishDocuments: track(runner.publishDocuments),
    readyWorkingCopy: track(runner.readyWorkingCopy),
    stopAttached: runner.stopAttached,
    readTicketFile: track(runner.readTicketFile),
    restartFeature: track(runner.restartFeature),
    discard: track(runner.discard),
    featureSlug: track(runner.featureSlug),
    ...(workingCopy && {
      workingCopy: {
        checkpoint: trackStep(trackCopy(workingCopy.checkpoint)),
        holdsCheckpoint: trackStep(trackCopy(workingCopy.holdsCheckpoint)),
        changedSince: trackStep(trackCopy(workingCopy.changedSince)),
        restore: trackStep(trackCopy(workingCopy.restore)),
        saveOutside: trackStep(trackCopy(workingCopy.saveOutside)),
        applyPatch: trackStep(trackCopy(workingCopy.applyPatch)),
      },
    }),
    counted: track,
    busy: () => working > 0,
    changingWorkingCopy: () => copying > 0,
    stepping: () => [...steps.keys()],
    holding: async (owners, work) => {
      let release = () => {}
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      for (const owner of owners) {
        held.set(owner, gate)
      }
      try {
        return await work()
      } finally {
        for (const owner of owners) {
          held.delete(owner)
        }
        release()
      }
    },
  }
}
