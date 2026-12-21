import type { HarnessUsage, Session, SkillRequest, StepAnswer, StepRun } from '@bernard/orchestrator/step/step'
import { messageOf } from '#cli/errors.ts'
import { spoken } from '#cli/time.ts'
import type { GitWork } from './git/git.ts'
import { ReportedCrash } from './runner.ts'
import { quote } from './shell.ts'
import {
  begin,
  dropFolder,
  followAttempt,
  interruption,
  type Running,
  readMachineUsage,
  startOf,
  writeHandoff,
} from './step-run.ts'

export const runSkill = async (
  work: GitWork,
  { request, running }: { request: SkillRequest; running: Running },
): Promise<StepRun> => {
  const { driver, launchOf, telemetry, pollMs, onEvent: emit } = work.context
  const { where, attemptId, signal, attempt, rejoin } = running
  const model = driver.model(request)
  const effort = driver.effort(request)
  const tier = request.tier
  emit({
    type: 'step.start',
    where,
    request,
    attemptId,
    model,
    ...(tier !== undefined && { tier }),
    ...startOf(attempt, rejoin),
  })

  let reported: HarnessUsage | undefined
  let reportedModel: string | undefined
  const began = Date.now()
  const sessionNow = async (): Promise<Session> => {
    const durationMs = Date.now() - began
    const measuredUsage = await readMachineUsage(work, { request, attempt })
    return {
      usage: { ...reported, durationMs, ...measuredUsage },
      model: reportedModel ?? model,
      tier,
      effort,
    }
  }
  const crash = async (message: string): Promise<never> => {
    const session = await sessionNow()
    await dropFolder(work, { request, attempt })
    emit({ type: 'step.end', where, request, error: message, ...session })
    throw new ReportedCrash(message, session)
  }
  await begin(attempt, {
    rejoin,
    signal,
    input: () => {
      const launch = launchOf(request)
      return {
        exports: driver.environment(),
        command: driver.command(request, { launch, folder: attempt.folder }).map(quote).join(' '),
        files: driver.files?.(launch) ?? {},
        merged: false,
      }
    },
    crash,
  })
  const { stream, followed: ended } = await followAttempt(attempt, {
    pollMs,
    maxSilence: request.maxSilence,
    signal,
    onLine: (line) => {
      telemetry.append({ kind: 'attempt-output', attempt: attemptId }, line)
      const readable = driver.readable(line)
      if (readable.text) {
        telemetry.append({ kind: 'attempt-log', attempt: attemptId }, readable.text)
      }
      if (readable.usage !== undefined) {
        reported = readable.usage
      }
      if (readable.model !== undefined) {
        reportedModel = readable.model
      }
    },
  })
  if (ended.end !== 'ended') {
    return crash(interruption(ended.end, `the session wrote nothing for ${spoken(request.maxSilence)}`))
  }
  let answer: StepAnswer
  try {
    answer = driver.answer(request, stream)
  } catch (error) {
    const reason = messageOf(error)
    return crash(`${reason} (exit ${ended.exit ?? 'unknown'}) ${ended.stderr.trim().slice(-500)}`.trim())
  }
  if (ended.exit === undefined) {
    return crash('the session ended without its exit code')
  }
  const session = await sessionNow()
  try {
    await writeHandoff(work, { request, handoff: answer.handoff })
  } catch (error) {
    const message = `writing the handoff failed: ${messageOf(error)}`
    emit({ type: 'step.end', where, request, error: message, ...session })
    throw new ReportedCrash(message, session)
  }
  emit({ type: 'step.end', where, request, outcome: answer.outcome, handoff: answer.handoff, ...session })
  return { outcome: answer.outcome, session }
}
