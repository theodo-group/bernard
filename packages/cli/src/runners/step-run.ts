import { StepNotFoundError } from '@bernard/orchestrator/ports'
import type { MachineUsage, StepRequest } from '@bernard/orchestrator/step/step'
import type { GitWork } from './git/git.ts'
import { workingCopyOf } from './git/working-copy-ref.ts'
import { machineUsage, measureScript } from './meter/machine-usage.ts'
import { type SupervisedAttempt, stopAttemptsBesides } from './supervised-attempt.ts'

export const readMachineUsage = async (
  { place, turns }: GitWork,
  { request, attempt }: { request: StepRequest; attempt: SupervisedAttempt },
): Promise<MachineUsage> => {
  try {
    const text = await turns.git(workingCopyOf(request), { kind: 'other', script: measureScript(attempt.folder) })
    return machineUsage(text, place.runner)
  } catch {
    return {}
  }
}

// Warning: a rejoin that fails, but for a step it cannot find, may leave the step's session running: it is stopped.
export const stoppedOnFailure = async <T>(
  { place, context, turns, live }: GitWork,
  { request, work }: { request: StepRequest; work: () => Promise<T> },
): Promise<T> => {
  try {
    return await work()
  } catch (error) {
    if (!(error instanceof StepNotFoundError)) {
      await turns
        .git(workingCopyOf(request), {
          kind: 'other',
          script: stopAttemptsBesides(Object.values(place.supervisors), {
            scratch: context.scratch,
            keep: live.besides(request.ref),
          }),
        })
        .catch(() => undefined)
    }
    throw error
  }
}
