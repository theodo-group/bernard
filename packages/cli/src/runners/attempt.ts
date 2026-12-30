import type { AttemptId } from '@bernard/contracts/ids'
import type {
  HarnessUsage,
  MachineUsage,
  Session,
  StepAnswer,
  StepRequest,
  StepRun,
} from '@bernard/orchestrator/step/step'
import { messageOf } from '#cli/errors.ts'
import type { GitWork } from './git/git.ts'
import { workingCopyOf } from './git/working-copy-ref.ts'
import { lines } from './lines.ts'
import { ReportedCrash } from './runner.ts'
import { quote } from './shell.ts'
import { readMachineUsage } from './step-run.ts'
import type { Followed, SupervisedAttempt } from './supervised-attempt.ts'

export interface AttemptAt<R extends StepRequest> {
  request: R
  where: string
  attemptId: AttemptId
  signal: AbortSignal | undefined
  supervised: SupervisedAttempt
  rejoin: boolean
}

export type Ended = Extract<Followed, { end: 'ended' }>

const STOPPED_ON_ABORT = 'the session was stopped, as its step was aborted'

export abstract class Attempt<R extends StepRequest = StepRequest> {
  readonly work: GitWork
  readonly request: R
  readonly where: string
  readonly attemptId: AttemptId
  readonly signal: AbortSignal | undefined
  readonly supervised: SupervisedAttempt
  readonly rejoin: boolean
  readonly began = Date.now()
  reported: HarnessUsage | undefined
  reportedModel: string | undefined
  exitCode: number | undefined
  measured: MachineUsage | undefined

  constructor(work: GitWork, { request, where, attemptId, signal, supervised, rejoin }: AttemptAt<R>) {
    this.work = work
    this.request = request
    this.where = where
    this.attemptId = attemptId
    this.signal = signal
    this.supervised = supervised
    this.rejoin = rejoin
  }

  protected abstract startFields(): Pick<Session, 'model' | 'tier'>
  protected abstract launch(): Parameters<SupervisedAttempt['start']>[0]
  protected abstract silence(): { maxSilence: number; message: string }
  protected abstract read(line: string): void
  protected abstract outcome(ended: Ended, stream: string): Promise<StepAnswer | { crash: string }>
  protected abstract session(): Promise<Session>

  async run(): Promise<StepRun> {
    await this.begin()
    const { stream, followed } = await this.follow()
    if (followed.end !== 'ended') {
      return this.crash(followed.end === 'aborted' ? STOPPED_ON_ABORT : this.silence().message)
    }
    const answer = await this.outcome(followed, stream)
    if ('crash' in answer) {
      return this.crash(answer.crash)
    }
    const session = await this.session()
    try {
      await this.writeHandoff(answer.handoff)
    } catch (error) {
      return this.handoffFailed(`writing the handoff failed: ${messageOf(error)}`, session)
    }
    return this.end(answer, session)
  }

  async begin(): Promise<void> {
    this.work.context.onEvent({
      type: 'step.start',
      where: this.where,
      request: this.request,
      attemptId: this.attemptId,
      ...this.startFields(),
      supervisor: this.supervised.supervisor.kind,
      ...(this.rejoin && { rejoined: true as const }),
    })
    if (this.rejoin || this.signal?.aborted === true) {
      return
    }
    try {
      await this.supervised.start(this.launch())
    } catch (error) {
      await this.crash(messageOf(error))
    }
  }

  async follow(): Promise<{ stream: string; followed: Followed }> {
    const chunks: Buffer[] = []
    const write = lines((line) => {
      if (line) {
        this.read(line)
      }
    })
    const followed: Followed =
      this.signal?.aborted === true
        ? { end: 'aborted' }
        : await this.supervised.follow({
            pollMs: this.work.context.pollMs,
            maxSilence: this.silence().maxSilence,
            signal: this.signal,
            onChunk: (chunk) => {
              chunks.push(chunk)
              write(chunk)
            },
          })
    write()
    if (followed.end !== 'ended') {
      await this.supervised.stop().catch(() => undefined)
    }
    return { stream: Buffer.concat(chunks).toString('utf8'), followed }
  }

  async measure(): Promise<MachineUsage> {
    this.measured ??= await readMachineUsage(this.work, { request: this.request, attempt: this.supervised })
    return this.measured
  }

  async writeHandoff(handoff: Record<string, unknown>): Promise<void> {
    const { handoffDir } = this.request
    if (handoffDir === undefined) {
      return
    }
    // The handoff joins the ticket's record, committed with the step's result line (IDR records-and-resume, IDR handoffs-and-review).
    await this.work.turns.git(workingCopyOf(this.request), {
      kind: 'record',
      script: [
        `mkdir -p ${quote(handoffDir)}`,
        `printf '%s\\n' ${quote(JSON.stringify(this.work.context.secrets.redact(handoff), null, 2))} > ${quote(`${handoffDir}/handoff.json`)}`,
      ].join('\n'),
    })
  }

  async crash(message: string): Promise<never> {
    const session = await this.session()
    await this.work.turns
      .git(workingCopyOf(this.request), { kind: 'other', script: `rm -rf -- ${quote(this.supervised.folder)}` })
      .catch(() => undefined)
    return this.failed(message, session)
  }

  protected handoffFailed(message: string, _session: Session): Promise<never> {
    return this.crash(message)
  }

  protected failed(message: string, session: Session): never {
    this.work.context.onEvent({
      type: 'step.end',
      where: this.where,
      request: this.request,
      error: message,
      ...session,
      ...(this.exitCode !== undefined && { exitCode: this.exitCode }),
    })
    throw new ReportedCrash(message, session)
  }

  end({ outcome, handoff }: StepAnswer, session: Session): StepRun {
    this.work.context.onEvent({
      type: 'step.end',
      where: this.where,
      request: this.request,
      outcome,
      handoff,
      ...session,
      ...(this.exitCode !== undefined && { exitCode: this.exitCode }),
    })
    return { outcome, session }
  }
}
