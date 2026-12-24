import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ActorId } from '@bernard/contracts/actor-id'
import { AttemptRef } from '@bernard/contracts/attempt-ref'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { AttemptId, BranchName, FeatureName, HandoffName, StepId } from '@bernard/contracts/ids'
import type { HarnessDriver } from '@bernard/orchestrator/ports'
import type { RecordLine } from '@bernard/orchestrator/record/layout'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { splitStamp } from '@bernard/telemetry/log-stamp'
import { id } from '@bernard/testing/ids'
import { aLaunch } from '@bernard/testing/step'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createCoderRunner } from '#cli/adapters/coder/runner.ts'
import type { RunnerEvent } from '#cli/runners/runner.ts'
import { createSecrets } from '#cli/secrets.ts'
import { coderEnv, fakeCoder, workspace as fakeWorkspace, remoteOf } from '#cli-test/helpers/fakes/coder.ts'
import { coderRunnerOf, IDENTITY } from '#cli-test/helpers/fakes/coder-runner.ts'
import { driver, outcome } from '#cli-test/helpers/fakes/driver.ts'
import { git } from '#cli-test/helpers/machine/git.ts'
import { SUPERVISORS } from '#cli-test/helpers/machine/supervisors.ts'
import { stopLeftAttemptsIn } from '#cli-test/helpers/machine/tmux.ts'

let dir: string

beforeEach(() => {
  dir = fakeCoder()
})
afterEach(() => {
  stopLeftAttemptsIn(join(dir, 'workspaces'), 'work')
})
const remote = () => remoteOf(dir)
const workspace = (name: string, branch?: string) => fakeWorkspace(dir, { name, branch })

const runner = () => coderRunnerOf(dir)

const remoteLog = (branch: string) => git(remote(), 'log', '--format=%s', branch).split('\n')
const planned = {
  kind: 'result',
  step: id.defaultStep('plan'),
  attempt: 1,
  outcome,
} satisfies RecordLine
const ATTEMPT_DIR = 'docs/features/demo/.pipeline/01/implement-1'
const demoTicket = ActorId.forTicket(FeatureName.parse('demo'), id.FIRST_TICKET)

describe('the Coder runner’s working copies', () => {
  it('stops when the feature’s workspace is on another branch than the feature’s', async () => {
    workspace('demo-plan')

    await expect(runner().publishDocuments(demoTicket.feature, planned)).rejects.toThrow(
      'workspace demo-plan is on main, expected feat/demo or feat/demo-<slug>',
    )
    expect(remoteLog('main')).toEqual(['init'])
  })

  it('restarts a running workspace whose agent shut down, as when its container is gone', async () => {
    workspace('demo-01', 'ticket/demo-01')
    writeFileSync(join(dir, 'agents', 'demo-01'), 'disconnected off')

    await runner().packFiles(demoTicket, ATTEMPT_DIR)

    expect(readFileSync(join(dir, 'restarted'), 'utf8')).toBe('demo-01\n')
  })

  it('stops when a ticket’s workspace is on another branch than the ticket’s', async () => {
    workspace('demo-01', 'ticket/demo-02')

    await expect(runner().packFiles(demoTicket, ATTEMPT_DIR)).rejects.toThrow(
      'workspace demo-01 is on ticket/demo-02, expected ticket/demo-01',
    )
  })

  it('never pushes the documents from main, though a session checked it out', async () => {
    const work = workspace('demo-plan', 'feat/demo')
    const coder = runner()
    await coder.publishDocuments(demoTicket.feature, planned)
    git(work, 'checkout', '-q', 'main')

    await expect(coder.publishDocuments(demoTicket.feature, planned)).rejects.toThrow(
      'only the feature branch or one of its tickets is pushed from this working copy',
    )
    expect(remoteLog('main')).toEqual(['init'])
  })
})

describe('the Coder runner’s attempts', () => {
  it.each([
    ['stdout only', ['printf', String.raw`{"n":1}\n{"n":2}\n`]],
    ['stdout and stderr', ['sh', '-c', 'echo \'{"n":1}\'; echo noise >&2; echo \'{"n":2}\'']],
  ])('writes an attempt’s raw output and readable log to the run’s telemetry, from %s', async (_title, argv) => {
    workspace('demo-01', 'ticket/demo-01')
    const telemetry = jsonlTelemetry(join(dir, 'runs'))
    const writer = telemetry.start(IDENTITY)
    const events: RunnerEvent[] = []
    const talking: HarnessDriver = {
      ...driver,
      command: () => argv,
      readable: (line) => ({ text: `read ${line}` }),
    }
    const coder = createCoderRunner(
      { template: 'bernard', repo: remote(), supervisor: 'none' },
      {
        context: {
          naming: DEFAULT_BRANCH_NAMING,
          driver: talking,
          launchOf: () => aLaunch(),
          telemetry: writer,
          features: 'docs/features',
          root: dir,
          scratch: 'tmp/factory',
          env: coderEnv(dir),
          secrets: createSecrets([]),
          pollMs: 50,
          onEvent: (e) => events.push(e),
          onFatal: () => {},
        },
        setup: { yes: true, env: {}, say: () => {} },
        supervisors: SUPERVISORS,
      },
    )

    await coder.run({
      ref: new AttemptRef(ActorId.forTicket(FeatureName.parse('demo'), id.FIRST_TICKET), {
        step: id.defaultStep('implement'),
        attempt: 1,
      }),
      branch: BranchName.parse('ticket/demo-01'),
      baseBranch: id.MAIN_BRANCH,
      prompt: { params: {} },
      subagents: [],
      handoff: HandoffName.parse('implement'),
      maxSilence: 60_000,
    })

    const attemptId = AttemptId.parse('demo-01/01-implement-1')
    expect(events.find((event) => event.type === 'step.start')).toMatchObject({
      type: 'step.start',
      where: 'demo-01',
      attemptId: attemptId,
    })
    expect(await telemetry.read(writer.run, { kind: 'attempt-output', attempt: attemptId })).toEqual([
      '{"n":1}',
      '{"n":2}',
    ])
    expect(await telemetry.read(writer.run, { kind: 'attempt-log', attempt: attemptId })).toEqual([
      expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z read \{"n":1\}$/),
      expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z read \{"n":2\}$/),
    ])
  })
})

describe('the Coder runner’s command steps', () => {
  const request = {
    ref: new AttemptRef(demoTicket, { step: StepId.parse('lint'), attempt: 1 }),
    branch: BranchName.parse('ticket/demo-01'),
    baseBranch: id.MAIN_BRANCH,
    handoffDir: 'docs/features/demo/.pipeline/01/lint-1',
    timeout: 30_000,
  }

  it('runs the command in the workspace, writes its handoff there, and logs stdout and stderr', async () => {
    const work = workspace('demo-01', 'ticket/demo-01')
    const telemetry = jsonlTelemetry(join(dir, 'runs'))
    const writer = telemetry.start(IDENTITY)
    const events: RunnerEvent[] = []
    const coder = createCoderRunner(
      { template: 'bernard', repo: remote(), supervisor: 'none' },
      {
        context: {
          naming: DEFAULT_BRANCH_NAMING,
          driver,
          launchOf: () => aLaunch(),
          telemetry: writer,
          features: 'docs/features',
          root: dir,
          scratch: 'tmp/factory',
          env: coderEnv(dir),
          secrets: createSecrets([]),
          pollMs: 50,
          onEvent: (e) => events.push(e),
          onFatal: () => {},
        },
        setup: { yes: true, env: {}, say: () => {} },
        supervisors: SUPERVISORS,
      },
    )

    const { outcome } = await coder.run({
      ...request,
      command: `echo out; echo err >&2; echo '{"failureClass":"lint","handoff":{"errors":2}}' > "$BERNARD_HANDOFF_DIR/result.json"; exit 1`,
    })

    expect(outcome).toMatchObject({ result: 'failed', failureClass: 'lint' })
    expect(JSON.parse(readFileSync(join(work, request.handoffDir, 'handoff.json'), 'utf8'))).toEqual({ errors: 2 })
    expect(existsSync(join(work, request.handoffDir, 'result.json'))).toBe(false)
    const attemptId = AttemptId.parse('demo-01/01-lint-1')
    const log = (await telemetry.read(writer.run, { kind: 'attempt-log', attempt: attemptId })) ?? []
    expect(log.map(splitStamp).sort((a, b) => a.line.localeCompare(b.line))).toEqual([
      { at: expect.any(String), line: 'err' },
      { at: expect.any(String), line: 'out' },
    ])
    expect(events.at(-1)).toMatchObject({ type: 'step.end', exitCode: 1 })
  })
})
