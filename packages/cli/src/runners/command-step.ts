import { commandOutcome } from '@bernard/orchestrator/command-step'
import {
  type CommandRequest,
  type MachineUsage,
  requestJson,
  type Session,
  type StepRun,
} from '@bernard/orchestrator/step/step'
import { messageOf } from '#cli/errors.ts'
import { spoken } from '#cli/time.ts'
import type { GitWork } from './git/git.ts'
import { machineUsage, measureScript, splitMeasured } from './meter/machine-usage.ts'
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

interface CommandPaths {
  requestDir: string
  requestFile: string
  handoffDir: string
  resultFile: string
  folder: string
  timeoutProbe: string
}

function commandScript(
  request: CommandRequest,
  { requestDir, requestFile, handoffDir, resultFile, folder, timeoutProbe }: CommandPaths,
): string {
  const program =
    'command' in request ? `bash -c ${quote(request.command)}` : quote(`.factory/scripts/${request.script}`)
  return [
    'set -e',
    `mkdir -p ${quote(handoffDir)} ${quote(requestDir)}`,
    `rm -f ${quote(resultFile)}`,
    `printf '%s\\n' ${quote(JSON.stringify(requestJson(request)))} > ${quote(requestFile)}`,
    `export BERNARD_REQUEST="$PWD"/${quote(requestFile)}`,
    `export BERNARD_HANDOFF_DIR="$PWD"/${quote(handoffDir)}`,
    `${timeoutProbe} </dev/null >/dev/null 2>&1 || { echo 'command steps run under a timeout that takes -s and -k' >&2; exit 127; }`,
    'set +e',
    `timeout -s TERM -k 5s ${request.timeout / 1000}s ${program} </dev/null &`,
    'child=$!',
    `trap 'kill -TERM "$child" 2>/dev/null' TERM INT HUP`,
    'wait "$child"',
    'code=$?',
    'trap - TERM INT HUP',
    'wait "$child" 2>/dev/null',
    `mv -f ${quote(resultFile)} ${quote(`${folder}/result.json`)} 2>/dev/null || true`,
    'exit "$code"',
  ].join('\n')
}

const COMMAND_GRACE = 60_000

export const runCommand = async (
  work: GitWork,
  { request, running }: { request: CommandRequest; running: Running },
): Promise<StepRun> => {
  const { context, turns } = work
  const { scratch, telemetry, pollMs, onEvent: emit } = context
  const { where, attemptId, signal, attempt, rejoin } = running
  emit({ type: 'step.start', where, request, attemptId, ...startOf(attempt, rejoin) })
  const name = `${request.step}-${request.attempt}`
  const requestFile = `${scratch}/requests/${name}/request.json`
  const handoffDir = request.handoffDir ?? `${scratch}/handoffs/${name}`
  const resultFile = `${handoffDir}/result.json`
  const command = commandScript(request, {
    requestDir: `${scratch}/requests/${name}`,
    requestFile,
    handoffDir,
    resultFile,
    folder: attempt.folder,
    timeoutProbe: work.timeoutProbe,
  })
  const began = Date.now()
  let code: number | undefined
  let measuredUsage: MachineUsage | undefined
  const crash = async (reason: string): Promise<never> => {
    const durationMs = Date.now() - began
    measuredUsage ??= await readMachineUsage(work, { request, attempt })
    const session: Session = { usage: { durationMs, ...measuredUsage } }
    await dropFolder(work, { request, attempt })
    emit({
      type: 'step.end',
      where,
      request,
      error: reason,
      ...session,
      ...(code !== undefined && { exitCode: code }),
    })
    throw new ReportedCrash(reason, session)
  }
  await begin(attempt, { rejoin, signal, input: () => ({ exports: {}, command, merged: true }), crash })
  const { followed: ended } = await followAttempt(attempt, {
    pollMs,
    maxSilence: request.timeout + COMMAND_GRACE,
    signal,
    onLine: (line) => {
      telemetry.append({ kind: 'attempt-output', attempt: attemptId }, line)
      telemetry.append({ kind: 'attempt-log', attempt: attemptId }, line)
    },
  })
  if (ended.end !== 'ended') {
    return crash(
      interruption(
        ended.end,
        `the command's session could not be followed for ${spoken(request.timeout + COMMAND_GRACE)}`,
      ),
    )
  }
  code = ended.exit
  if (code === undefined) {
    return crash('the runner failed before the command reported its exit code')
  }
  const durationMs = Date.now() - began
  let text: string
  try {
    const read = splitMeasured(
      await turns.git(request, {
        kind: 'other',
        script: [
          measureScript(attempt.folder),
          `cat -- ${quote(`${attempt.folder}/result.json`)} 2>/dev/null || true`,
        ].join('\n'),
      }),
    )
    measuredUsage = machineUsage(read.measured, work.place.runner)
    text = read.rest
  } catch (error) {
    return crash(`reading the command's result failed: ${messageOf(error)}`)
  }
  const session: Session = { usage: { durationMs, ...measuredUsage } }
  const result = commandOutcome({
    code,
    text,
    request,
    resultFile,
  })
  if ('crash' in result) {
    return crash(result.crash)
  }
  const { outcome, handoff, warning } = result
  if (warning !== undefined) {
    emit({ type: 'warning', message: warning })
  }
  try {
    await writeHandoff(work, { request, handoff })
  } catch (cause) {
    return crash(`writing the handoff failed: ${messageOf(cause)}`)
  }
  emit({ type: 'step.end', where, request, outcome, handoff, ...session, exitCode: code })
  return { outcome, session }
}
