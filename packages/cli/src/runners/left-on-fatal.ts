import { parked } from '@bernard/orchestrator/record/parked'
import type { Runner } from './runner.ts'

export function leftOnFatal<R extends Runner>(runner: R, fatal: () => Error | undefined): R {
  const leave =
    <A extends unknown[], T>(work: (...args: A) => Promise<T>) =>
    async (...args: A): Promise<T> => {
      try {
        return await work(...args)
      } catch (error) {
        // Warning: a step that fails once the run holds a fatal error never settles, so the machine takes neither a
        // crash nor a retry from it: the run stops on that error, and a resume finds the step left by the stopped run.
        if (fatal() !== undefined) {
          return parked()
        }
        throw error
      }
    }
  // Warning: the working copy's operations still fail, as the orchestrator restores a step's files once saving its
  // out-of-scope patch failed on a leak.
  return { ...runner, run: leave(runner.run), rejoin: leave(runner.rejoin) }
}
