import type { StepRequest } from '@bernard/orchestrator/step/step'
import type { Runner } from './runner.ts'

/** The runner, counting what it is working on, so a run that waits on nothing but a human can tell. */
export function tracked(runner: Runner): Runner & {
  busy: () => boolean
  changingWorkingCopy: () => boolean
  stepping: () => string[]
  holding: <Result>(names: string[], work: () => Promise<Result>) => Promise<Result>
  counted: <Params extends unknown[], Result>(
    work: (...params: Params) => Promise<Result>,
  ) => (...params: Params) => Promise<Result>
} {
  let working = 0
  let copying = 0
  const steps = new Map<string, number>()
  const held = new Map<string, Promise<void>>()
  const trackStep =
    <Params extends [StepRequest, ...unknown[]], Result>(work: (...params: Params) => Promise<Result>) =>
    async (...params: Params): Promise<Result> => {
      const [request] = params
      const { name } = request.ref.actorId
      steps.set(name, (steps.get(name) ?? 0) + 1)
      try {
        await held.get(name)
        return await work(...params)
      } finally {
        const left = (steps.get(name) ?? 1) - 1
        if (left === 0) {
          steps.delete(name)
        } else {
          steps.set(name, left)
        }
      }
    }
  const track =
    <Params extends unknown[], Result>(work: (...params: Params) => Promise<Result>) =>
    async (...params: Params): Promise<Result> => {
      working += 1
      try {
        return await work(...params)
      } finally {
        working -= 1
      }
    }
  const trackCopy =
    <Params extends unknown[], Result>(work: (...params: Params) => Promise<Result>) =>
    async (...params: Params): Promise<Result> => {
      copying += 1
      try {
        return await track(work)(...params)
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
    holding: async (names, work) => {
      let release = () => {}
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      for (const name of names) {
        held.set(name, gate)
      }
      try {
        return await work()
      } finally {
        for (const name of names) {
          held.delete(name)
        }
        release()
      }
    },
  }
}
