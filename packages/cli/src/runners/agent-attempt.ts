import type { AgentRequest, Session, StepAnswer } from '@bernard/orchestrator/step/step'
import { messageOf } from '#cli/errors.ts'
import { spoken } from '#cli/time.ts'
import { Attempt, type AttemptAt, type Ended } from './attempt.ts'
import type { GitWork } from './git/git.ts'
import { quote } from './shell.ts'

export class AgentAttempt extends Attempt<AgentRequest> {
  readonly model: string | undefined
  readonly effort: Session['effort']

  constructor(work: GitWork, at: AttemptAt<AgentRequest>) {
    super(work, at)
    this.model = work.context.driver.model(at.request)
    this.effort = work.context.driver.effort(at.request)
  }

  protected startFields() {
    const { tier } = this.request
    return { model: this.model, ...(tier !== undefined && { tier }) }
  }

  protected launch() {
    const { driver, launchOf } = this.work.context
    const launch = launchOf(this.request)
    return {
      exports: driver.environment(),
      command: driver.command(this.request, { launch, folder: this.supervised.folder }).map(quote).join(' '),
      files: driver.files?.(launch) ?? {},
      merged: false,
    }
  }

  protected silence() {
    const { maxSilence } = this.request
    return { maxSilence, message: `the session wrote nothing for ${spoken(maxSilence)}` }
  }

  protected read(line: string) {
    const { telemetry, driver } = this.work.context
    telemetry.append({ kind: 'attempt-output', attempt: this.attemptId }, line)
    const readable = driver.readable(line)
    if (readable.text) {
      telemetry.append({ kind: 'attempt-log', attempt: this.attemptId }, readable.text)
    }
    if (readable.usage !== undefined) {
      this.reported = readable.usage
    }
    if (readable.model !== undefined) {
      this.reportedModel = readable.model
    }
  }

  protected async outcome(ended: Ended, stream: string): Promise<StepAnswer | { crash: string }> {
    let answer: StepAnswer
    try {
      answer = this.work.context.driver.answer(this.request, stream)
    } catch (error) {
      const reason = messageOf(error)
      return { crash: `${reason} (exit ${ended.exit ?? 'unknown'}) ${ended.stderr.trim().slice(-500)}`.trim() }
    }
    if (ended.exit === undefined) {
      return { crash: 'the session ended without its exit code' }
    }
    return answer
  }

  protected async session(): Promise<Session> {
    const durationMs = Date.now() - this.began
    const measured = await this.measure()
    return {
      usage: { ...this.reported, durationMs, ...measured },
      model: this.reportedModel ?? this.model,
      tier: this.request.tier,
      effort: this.effort,
    }
  }

  protected override async handoffFailed(message: string, session: Session): Promise<never> {
    return this.failed(message, session)
  }
}
