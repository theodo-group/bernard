import type { AttemptId } from '@bernard/contracts/ids'
import { StepNotFoundError } from '@bernard/orchestrator/ports'
import type { MachineUsage, StepRequest } from '@bernard/orchestrator/step/step'
import { messageOf } from '#cli/errors.ts'
import type { GitWork } from './git/git.ts'
import { lines } from './lines.ts'
import { machineUsage, measureScript } from './meter/machine-usage.ts'
import { quote } from './shell.ts'
import { type Followed, type SupervisedAttempt, stopAttemptsBesides } from './supervised-attempt.ts'

interface Supervised {
  attempt: SupervisedAttempt
  rejoin: boolean
}

export type Running = Supervised & { where: string; attemptId: AttemptId; signal: AbortSignal | undefined }

export const startOf = (attempt: SupervisedAttempt, rejoin: boolean) => ({
  supervisor: attempt.supervisor.kind,
  ...(rejoin && { rejoined: true as const }),
})

const STOPPED_ON_ABORT = 'the session was stopped, as its step was aborted'

export const interruption = (end: 'aborted' | 'silent', silent: string) =>
  end === 'aborted' ? STOPPED_ON_ABORT : silent

export const followAttempt = async (
  attempt: SupervisedAttempt,
  {
    pollMs,
    maxSilence,
    signal,
    onLine,
  }: {
    pollMs: number | undefined
    maxSilence: number
    signal: AbortSignal | undefined
    onLine: (line: string) => void
  },
): Promise<{ stream: string; followed: Followed }> => {
  const chunks: Buffer[] = []
  const write = lines((line) => {
    if (line) {
      onLine(line)
    }
  })
  const followed: Followed =
    signal?.aborted === true
      ? { end: 'aborted' }
      : await attempt.follow({
          pollMs,
          maxSilence,
          signal,
          onChunk: (chunk) => {
            chunks.push(chunk)
            write(chunk)
          },
        })
  write()
  if (followed.end !== 'ended') {
    await attempt.stop().catch(() => undefined)
  }
  return { stream: Buffer.concat(chunks).toString('utf8'), followed }
}

export const begin = async (
  attempt: SupervisedAttempt,
  {
    rejoin,
    signal,
    input,
    crash,
  }: {
    rejoin: boolean
    signal: AbortSignal | undefined
    input: () => Parameters<SupervisedAttempt['start']>[0]
    crash: (message: string) => Promise<never>
  },
): Promise<void> => {
  if (rejoin || signal?.aborted === true) {
    return
  }
  try {
    await attempt.start(input())
  } catch (error) {
    await crash(messageOf(error))
  }
}

export const readMachineUsage = async (
  { place, turns }: GitWork,
  { request, attempt }: { request: StepRequest; attempt: SupervisedAttempt },
): Promise<MachineUsage> => {
  try {
    const text = await turns.git(request, { kind: 'other', script: measureScript(attempt.folder) })
    return machineUsage(text, place.runner)
  } catch {
    return {}
  }
}

export const dropFolder = (
  { turns }: GitWork,
  { request, attempt }: { request: StepRequest; attempt: SupervisedAttempt },
) => turns.git(request, { kind: 'other', script: `rm -rf -- ${quote(attempt.folder)}` }).catch(() => undefined)

export const writeHandoff = async (
  { context, turns }: GitWork,
  { request, handoff }: { request: StepRequest; handoff: Record<string, unknown> },
) => {
  const { handoffDir } = request
  if (handoffDir === undefined) {
    return
  }
  // The handoff joins the ticket's record, committed with the step's result line (ADR-0017, ADR-0025).
  await turns.git(request, {
    kind: 'record',
    script: [
      `mkdir -p ${quote(handoffDir)}`,
      `printf '%s\\n' ${quote(JSON.stringify(context.secrets.redact(handoff), null, 2))} > ${quote(`${handoffDir}/handoff.json`)}`,
    ].join('\n'),
  })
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
        .git(request, {
          kind: 'other',
          script: stopAttemptsBesides(Object.values(place.supervisors), {
            scratch: context.scratch,
            keep: live.besides(request),
          }),
        })
        .catch(() => undefined)
    }
    throw error
  }
}
