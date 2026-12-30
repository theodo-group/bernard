import { commandOutcome } from '@bernard/orchestrator/session/command-step'
import { type CommandRequest, requestJson, type Session, type StepAnswer } from '@bernard/orchestrator/step/step'
import { messageOf } from '#cli/errors.ts'
import { spoken } from '#cli/time.ts'
import { Attempt, type AttemptAt, type Ended } from './attempt.ts'
import type { GitWork } from './git/git.ts'
import { workingCopyOf } from './git/working-copy-ref.ts'
import { machineUsage, measureScript, splitMeasured } from './meter/machine-usage.ts'
import { quote } from './shell.ts'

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

export class CommandAttempt extends Attempt<CommandRequest> {
  readonly requestDir: string
  readonly handoffDir: string

  constructor(work: GitWork, at: AttemptAt<CommandRequest>) {
    super(work, at)
    const name = at.request.ref.folder
    this.requestDir = `${work.context.scratch}/requests/${name}`
    this.handoffDir = at.request.handoffDir ?? `${work.context.scratch}/handoffs/${name}`
  }

  protected startFields() {
    return {}
  }

  protected launch() {
    const command = commandScript(this.request, {
      requestDir: this.requestDir,
      requestFile: `${this.requestDir}/request.json`,
      handoffDir: this.handoffDir,
      resultFile: `${this.handoffDir}/result.json`,
      folder: this.supervised.folder,
      timeoutProbe: this.work.timeoutProbe,
    })
    return { exports: {}, command, merged: true }
  }

  protected silence() {
    const maxSilence = this.request.timeout + COMMAND_GRACE
    return { maxSilence, message: `the command's session could not be followed for ${spoken(maxSilence)}` }
  }

  protected read(line: string) {
    const { telemetry } = this.work.context
    telemetry.append({ kind: 'attempt-output', attempt: this.attemptId }, line)
    telemetry.append({ kind: 'attempt-log', attempt: this.attemptId }, line)
  }

  protected async outcome(ended: Ended): Promise<StepAnswer | { crash: string }> {
    const code = ended.exit
    this.exitCode = code
    if (code === undefined) {
      return { crash: 'the runner failed before the command reported its exit code' }
    }
    const { folder } = this.supervised
    let text: string
    try {
      const read = splitMeasured(
        await this.work.turns.git(workingCopyOf(this.request), {
          kind: 'other',
          script: [measureScript(folder), `cat -- ${quote(`${folder}/result.json`)} 2>/dev/null || true`].join('\n'),
        }),
      )
      this.measured = machineUsage(read.measured, this.work.place.runner)
      text = read.rest
    } catch (error) {
      return { crash: `reading the command's result failed: ${messageOf(error)}` }
    }
    const result = commandOutcome({
      code,
      text,
      request: this.request,
      resultFile: `${this.handoffDir}/result.json`,
    })
    if ('crash' in result) {
      return result
    }
    const { outcome, handoff, warning } = result
    if (warning !== undefined) {
      this.work.context.onEvent({ type: 'warning', message: warning })
    }
    return { outcome, handoff }
  }

  protected async session(): Promise<Session> {
    const durationMs = Date.now() - this.began
    return { usage: { durationMs, ...(await this.measure()) } }
  }
}
