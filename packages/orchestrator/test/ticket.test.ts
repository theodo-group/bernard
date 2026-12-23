import { ActorId } from '@bernard/contracts/actor-id'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { StepId } from '@bernard/contracts/ids'
import { PipelineSchema } from '@bernard/contracts/pipeline/pipeline'
import { fakeWorkingCopy } from '@bernard/testing/doubles'
import { aLinearUpstream } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { waitFor } from 'xstate'
import type { FeatureRun } from '#orchestrator/feature/feature-run.ts'
import type { StepRunner, WorkingCopy } from '#orchestrator/ports.ts'
import { parseRecord, type RecordLine, settledOutcome } from '#orchestrator/record/layout.ts'
import { startFeature } from '#orchestrator/record/record.ts'
import { isAt } from '#orchestrator/status/status.ts'
import { isCommandRequest, type StepOutcome, type StepRequest } from '#orchestrator/step/step.ts'

type Result = Partial<StepOutcome> | Error

/** Passes every step but the commands, whose results are scripted in order. */
function fakeRunner(commandResults: Result[], workingCopy?: WorkingCopy) {
  const results = [...commandResults]
  const calls: StepRequest[] = []
  const runner: StepRunner = {
    ...(workingCopy && { workingCopy }),
    run: async (request) => {
      calls.push(request)
      if (request.ref.step === 'tickets') {
        return { outcome: { result: 'passed', decisions: [], tickets: [{ id: id.FIRST_TICKET, dependsOn: [] }] } }
      }
      const next = isCommandRequest(request) ? results.shift() : undefined
      if (next instanceof Error) {
        throw next
      }
      return { outcome: { result: 'passed', decisions: [], ...next } }
    },
  }
  return { runner, calls }
}

function pipelineOf(
  lint: Record<string, unknown>,
  { maxCrashes = 0, scopes = {} }: { maxCrashes?: number; scopes?: Record<string, unknown> } = {},
) {
  return PipelineSchema.parse({
    scopes,
    upstream: aLinearUpstream('plan'),
    maxCrashes,
    delivery: {
      graphs: {
        ticket: {
          steps: {
            implement: { prompt: 'implement', onPass: 'lint' },
            lint: { command: 'pnpm lint', onPass: 'report', onFail: 'implement', ...lint },
            report: { prompt: 'report', onPass: 'DONE' },
          },
        },
      },
    },
  })
}

async function run(pipeline: ReturnType<typeof pipelineOf>, runner: StepRunner) {
  const files = new Map<string, string>()
  const append = async ({ name }: ActorId, line: RecordLine) => {
    files.set(name, `${files.get(name) ?? ''}${JSON.stringify(line)}\n`)
  }
  const started = await startFeature({
    feature: id.FEATURE,
    naming: DEFAULT_BRANCH_NAMING,
    name: 'bugfix',
    pipeline,
    runner,
    append,
  })
  started.machine.start()
  const ticketLines = () =>
    parseRecord(files.get(id.FIRST_TICKET) ?? '', ActorId.forTicket(id.FEATURE, id.FIRST_TICKET))
  return { started, ticketLines }
}

async function ticketAt(started: FeatureRun, path: string) {
  const { machineId } = ActorId.forTicket(id.FEATURE, id.FIRST_TICKET)
  const parent = await waitFor(started.machine, (s) => machineId in s.children, { timeout: 2000 })
  const child = parent.children[machineId]
  if (!child) {
    throw new Error('the ticket has no actor')
  }
  return waitFor(child, (s) => 'context' in s && isAt(s, `${s.context.graph}.${path}`), { timeout: 2000 })
}

const lintResults = (lines: RecordLine[]) =>
  lines.flatMap((line) => {
    const settled = settledOutcome(line)
    if (settled?.step === 'lint') {
      return [{ attempt: settled.attempt, result: settled.outcome.result, failureClass: settled.outcome.failureClass }]
    }
    return line.kind === 'crash' && line.step === 'lint' ? [{ attempt: line.attempt, result: 'crashed' }] : []
  })

describe('a command step in a ticket graph', () => {
  it('asks for a command request with the step’s timeout, or the pipeline’s default, and goes on at onPass', async () => {
    const { runner, calls } = fakeRunner([{ result: 'passed' }])
    const { started, ticketLines } = await run(pipelineOf({ timeout: '2m' }), runner)
    await waitFor(started.machine, (s) => s.status === 'done', { timeout: 2000 })

    const lint = calls.find((call) => call.ref.step === 'lint')
    expect(lint).toMatchObject({ ref: { step: 'lint', attempt: 1 }, command: 'pnpm lint', timeout: 120_000 })
    expect(lint).not.toHaveProperty('prompt')
    expect(lintResults(ticketLines())).toEqual([{ attempt: 1, result: 'passed', failureClass: undefined }])
  })

  it('checks the write scope around a command, and fails it when it wrote outside', async () => {
    const restored: string[][] = []
    const workingCopy: WorkingCopy = {
      checkpoint: async () => 'start',
      holdsCheckpoint: async () => true,
      changedSince: async (request) => (request.ref.step === 'lint' ? ['src/generated.ts'] : []),
      restore: async (_request, { paths }) => {
        restored.push(paths)
      },
      saveOutside: async () => [],
      applyPatch: async () => {},
    }
    const { runner, calls } = fakeRunner([{ result: 'passed' }], workingCopy)
    const { started, ticketLines } = await run(
      pipelineOf({ maxFailures: 0 }, { maxCrashes: 0, scopes: { lint: { write: ['reports/**'] } } }),
      runner,
    )
    await ticketAt(started, 'BLOCK')

    expect(calls.find((call) => call.ref.step === 'lint')).toMatchObject({ writeScope: ['reports/**'] })
    expect(restored[0]).toEqual(['src/generated.ts'])
    expect(lintResults(ticketLines())[0]).toEqual({ attempt: 1, result: 'failed', failureClass: 'out-of-scope-write' })
  })

  it('blocks a command whose write scope check keeps failing', async () => {
    const { workingCopy } = fakeWorkingCopy({}, { changedSinceThrows: 3 })
    const { runner, calls } = fakeRunner([{ result: 'passed' }], workingCopy)
    const { started, ticketLines } = await run(
      pipelineOf({ maxFailures: 0 }, { maxCrashes: 0, scopes: { lint: { write: ['reports/**'] } } }),
      runner,
    )
    await ticketAt(started, 'lint.blocked')

    expect(calls.filter((call) => call.ref.step === 'lint')).toHaveLength(1)
    expect(lintResults(ticketLines())).toEqual([])
    expect(ticketLines()).toContainEqual(expect.objectContaining({ kind: 'scope', step: 'lint', error: 'git failed' }))
  })

  it('gives a command without a timeout the pipeline’s commandTimeout, ten minutes by default', async () => {
    const { runner, calls } = fakeRunner([])
    const { started } = await run(pipelineOf({}), runner)
    await waitFor(started.machine, (s) => s.status === 'done', { timeout: 2000 })
    expect(calls.find((call) => call.ref.step === 'lint')).toMatchObject({ timeout: 600_000 })
  })

  it('runs a script as a command request that names it', async () => {
    const { runner, calls } = fakeRunner([])
    const pipeline = pipelineOf({})
    const steps = pipeline.delivery.graphs.ticket?.steps
    if (steps === undefined) {
      throw new Error('no ticket graph')
    }
    steps.lint = { script: 'check.sh', onPass: StepId.parse('report'), onExhausted: 'BLOCK' }
    const { started } = await run(pipeline, runner)
    await waitFor(started.machine, (s) => s.status === 'done', { timeout: 2000 })
    expect(calls.find((call) => call.ref.step === 'lint')).toMatchObject({ script: 'check.sh' })
  })

  it('sends a failed command to onFail, and records each attempt', async () => {
    const { runner, calls } = fakeRunner([{ result: 'failed', failureClass: 'default', error: 'lint' }])
    const { started, ticketLines } = await run(pipelineOf({}), runner)
    await waitFor(started.machine, (s) => s.status === 'done', { timeout: 2000 })

    expect(calls.filter((call) => call.ref.actorId.ticket).map((call) => call.ref.step)).toEqual([
      'implement',
      'lint',
      'implement',
      'lint',
      'report',
    ])
    expect(calls.filter((call) => call.ref.step === 'implement')[1]?.failures).toMatchObject([
      {
        step: { id: 'lint', attempt: 1 },
        class: 'default',
      },
    ])
    expect(lintResults(ticketLines())).toEqual([
      { attempt: 1, result: 'failed', failureClass: 'default' },
      { attempt: 2, result: 'passed', failureClass: undefined },
    ])
  })

  it('follows onExhausted once maxFailures is spent', async () => {
    const failed = { result: 'failed' as const }
    const { runner, calls } = fakeRunner([failed, failed, failed])
    const { started } = await run(pipelineOf({ maxFailures: 1, onExhausted: 'report' }), runner)
    await waitFor(started.machine, (s) => s.status === 'done', { timeout: 2000 })
    expect(calls.filter((call) => call.ref.step === 'lint')).toHaveLength(2)
  })

  it('parks the ticket on a failure with no failures left and onExhausted at BLOCK', async () => {
    const failed = { result: 'failed' as const }
    const { runner, calls } = fakeRunner([failed, failed, failed])
    const { started } = await run(pipelineOf({ maxFailures: 1 }), runner)
    await ticketAt(started, 'BLOCK')
    expect(calls.filter((call) => call.ref.step === 'lint')).toHaveLength(2)
  })

  it('parks the ticket on a blocked command', async () => {
    const { runner } = fakeRunner([{ result: 'blocked', error: 'needs a token' }])
    const { started, ticketLines } = await run(pipelineOf({}), runner)
    await ticketAt(started, 'lint.blocked')
    expect(lintResults(ticketLines())).toEqual([{ attempt: 1, result: 'blocked', failureClass: undefined }])
  })

  it('runs a crashed command again up to maxCrashes, then fails the step', async () => {
    const { runner, calls } = fakeRunner([new Error('timed out'), new Error('timed out')])
    const { started, ticketLines } = await run(pipelineOf({}, { maxCrashes: 1 }), runner)
    await ticketAt(started, 'lint.failed')
    expect(calls.filter((call) => call.ref.step === 'lint')).toHaveLength(2)
    expect(lintResults(ticketLines()).at(-1)).toMatchObject({ result: 'crashed' })
  })
})

describe('the crashes of a command step', () => {
  it('do not count as failures: a crash and a failure leave a failure to spend before the ticket parks', async () => {
    const failed = { result: 'failed' as const }
    const { runner, calls } = fakeRunner([new Error('timed out'), failed, failed])
    const { started } = await run(pipelineOf({ maxFailures: 1 }, { maxCrashes: 1 }), runner)
    await ticketAt(started, 'BLOCK')
    expect(calls.filter((call) => call.ref.step === 'lint').map((call) => call.ref.attempt)).toEqual([1, 2, 3])
  })
})

describe('the state of a step', () => {
  it('is kept in a state of its own: a crash counted on one step leaves the state of another untouched', async () => {
    const { runner } = fakeRunner([new Error('timed out'), new Error('timed out')])
    const { started } = await run(pipelineOf({}, { maxCrashes: 1 }), runner)
    const failed = await ticketAt(started, 'lint.failed')
    const steps = 'context' in failed ? failed.context.steps : {}

    expect(steps[StepId.parse('lint')]).toMatchObject({ crashes: 1 })
    expect(steps[StepId.parse('implement')]).toMatchObject({ crashes: 0, last: { result: 'passed' } })
  })
})

describe('a command step in the upstream steps', () => {
  const upstreamOf = (step: Record<string, unknown>) =>
    PipelineSchema.parse({
      upstream: {
        start: 'setup',
        steps: { setup: { ...step, onPass: 'plan' }, ...aLinearUpstream('plan').steps },
      },
      delivery: {
        graphs: {
          ticket: {
            steps: {
              implement: { prompt: 'implement', onPass: 'report' },
              report: { prompt: 'report', onPass: 'DONE' },
            },
          },
        },
      },
    })

  it('runs a command with no ticket and the pipeline’s commandTimeout, then the next step on passed', async () => {
    const { runner, calls } = fakeRunner([{ result: 'passed' }])
    const { started } = await run(upstreamOf({ command: 'pnpm install' }), runner)
    await waitFor(started.machine, (s) => s.status === 'done', { timeout: 2000 })

    const [setup, plan] = calls
    expect(setup).toMatchObject({ ref: { step: 'setup' }, command: 'pnpm install', timeout: 600_000 })
    expect(setup?.ref.actorId.ticket).toBeUndefined()
    expect(plan?.ref.step).toBe('plan')
  })

  it('runs a script with the step’s own timeout', async () => {
    const { runner, calls } = fakeRunner([{ result: 'passed' }])
    const { started } = await run(upstreamOf({ script: 'setup.sh', timeout: '30s' }), runner)
    await waitFor(started.machine, (s) => s.status === 'done', { timeout: 2000 })
    expect(calls[0]).toMatchObject({ ref: { step: 'setup' }, script: 'setup.sh', timeout: 30_000 })
  })

  it('does not go on when the command fails: it runs again until its failures are spent, then parks', async () => {
    const failed = { result: 'failed', error: 'no network' } as const
    const { runner, calls } = fakeRunner([failed, failed, failed])
    const { started } = await run(upstreamOf({ command: 'pnpm install' }), runner)
    await waitFor(started.machine, (s) => isAt(s, 'BLOCK'), { timeout: 2000 })
    expect(calls.map((call) => call.ref.step)).toEqual(['setup', 'setup', 'setup'])
  })
})
