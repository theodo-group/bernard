import { AttemptId } from '@bernard/contracts/ids'
import { StepNotFoundError } from '@bernard/orchestrator/ports'
import { isCommandRequest, type StepRequest, type StepRun } from '@bernard/orchestrator/step/step'
import { AgentAttempt } from '#cli/runners/agent-attempt.ts'
import type { Attempt, AttemptAt } from '#cli/runners/attempt.ts'
import { withFeatureDocuments } from '#cli/runners/branch-scripts.ts'
import { CommandAttempt } from '#cli/runners/command-attempt.ts'
import { workingCopyOf } from '#cli/runners/git/working-copy-ref.ts'
import type { Runner } from '#cli/runners/runner.ts'
import { stoppedOnFailure } from '#cli/runners/step-run.ts'
import { foundAttempt, type SupervisedAttempt, supervisedAttempt } from '#cli/runners/supervised-attempt.ts'
import { type Supervisor, supervisorPresent } from '#cli/runners/supervisor.ts'
import type { GitWork } from './git.ts'

export function gitSteps(work: GitWork): Pick<Runner, 'stopAttached' | 'run' | 'rejoin'> {
  const { place, context, turns } = work
  const { features, scratch, onEvent: emit } = context
  let sequence = 0
  const attached = new Set<SupervisedAttempt>()
  // Warning: once the run stops, no step starts and none settles: an attempt it stopped is no crash, and has no retry.
  let stopping = false
  const unsettled = new Promise<never>(() => undefined)

  const attemptOf = (request: StepRequest, supervisor: Supervisor): SupervisedAttempt =>
    supervisedAttempt((script, options) => place.shell(request.ref.actorId, { script, ...options }), {
      scratch: scratch,
      ref: request.ref,
      supervisor: supervisor,
      supervisors: Object.values(place.supervisors),
      keep: () => work.live.besides(request.ref),
    })

  const attemptFor = ({ request, ...at }: AttemptAt<StepRequest>): Attempt =>
    isCommandRequest(request)
      ? new CommandAttempt(work, { request, ...at })
      : new AgentAttempt(work, { request, ...at })

  const runStep = async (
    request: StepRequest,
    { where, signal, rejoined }: { where: string; signal: AbortSignal | undefined; rejoined?: Supervisor },
  ) => {
    const supervised = attemptOf(request, rejoined ?? (await place.supervisor(where)))
    sequence += 1
    const attemptId = AttemptId.parse(`${where}/${String(sequence).padStart(2, '0')}-${request.ref.folder}`)
    if (stopping) {
      return unsettled
    }
    if (supervised.supervisor.held) {
      attached.add(supervised)
    }
    let ran: StepRun
    work.live.add(request.ref)
    try {
      ran = await attemptFor({
        request,
        where,
        attemptId,
        signal,
        supervised,
        rejoin: rejoined !== undefined,
      }).run()
    } catch (error) {
      if (stopping) {
        return unsettled
      }
      throw error
    } finally {
      work.live.delete(request.ref)
      attached.delete(supervised)
    }
    return stopping ? unsettled : ran
  }

  const rejoinStep = async (request: StepRequest, signal: AbortSignal | undefined) => {
    const where = await turns.placeFor(workingCopyOf(request), 'rejoin')
    const { label } = request.ref
    const found = await foundAttempt((script, given) => place.shell(request.ref.actorId, { script, ...given }), {
      scratch,
      ref: request.ref,
    })
    if (found === undefined) {
      throw new StepNotFoundError(`${where} holds no step folder of ${label}`)
    }
    const supervisor = place.supervisors[found.supervisor]
    if (!found.ended && supervisor.held) {
      await attemptOf(request, supervisor).stop()
      throw new StepNotFoundError(`${label} ran attached to the stopped run, which it cannot outlive`)
    }
    if (
      !found.ended &&
      !(await supervisorPresent((script, given) => place.shell(request.ref.actorId, { script, ...given }), {
        supervisor,
        where,
        timeout: turns.timeout,
      }))
    ) {
      emit({
        type: 'warning',
        message: `${where} has no ${supervisor.package ?? supervisor.kind} any more, which ran ${label}: it cannot be followed, and runs again`,
      })
      throw new StepNotFoundError(`${where} has no ${supervisor.kind} to follow ${label} in`)
    }
    return runStep(request, { where, signal, rejoined: supervisor })
  }

  return {
    async stopAttached() {
      stopping = true
      await Promise.all([...attached].map((attempt) => attempt.stop().catch(() => undefined)))
    },

    async run(request, options) {
      const where = await turns.placeFor(workingCopyOf(request), 'step')
      if (request.ref.actorId.ticket !== undefined && request.featureBranch !== undefined) {
        await turns.git(workingCopyOf(request), {
          kind: 'prepare',
          script: withFeatureDocuments(place.ticketBranches, {
            folder: `${features}/${request.ref.actorId.feature}`,
            featureBranch: request.featureBranch,
          }),
        })
      }
      return runStep(request, { where, signal: options?.signal })
    },

    async rejoin(request, options) {
      return stoppedOnFailure(work, { request, work: () => rejoinStep(request, options?.signal) })
    },
  }
}
