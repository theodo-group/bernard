import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ActorId } from '@bernard/contracts/actor-id'
import { FeatureName, TicketId } from '@bernard/contracts/ids'
import { describe, expect, it, type TestContext } from 'vitest'
import { processRunHost } from '#cli/adapters/local/process-run-host.ts'
import { createLocalRunner } from '#cli/adapters/local/runner.ts'
import { tmux } from '#cli/adapters/tmux/supervisor.ts'
import { block } from '#cli/answers/block.ts'
import { FeatureHeldError, type Holder, HolderUnknownError } from '#cli/processes/lock.ts'
import { RecordError, RunnerError } from '#cli/records/records.ts'
import { none } from '#cli/runners/none.ts'
import type { CreateRunHost } from '#cli/runners/run-host.ts'
import type { FakeTicket } from '#cli-test/helpers/fakes/claude.ts'
import { testEnv } from '#cli-test/helpers/machine/test-env.ts'
import { type CliProject, cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { branchRecords } from '#cli-test/helpers/records/branch-records.ts'
import { recordCommits, recordFile } from '#cli-test/helpers/records/records-on-remote.ts'
import { createJsonlTelemetry } from '#cli-test/helpers/records/telemetry.ts'
import type { Finished } from '#cli-test/helpers/runs/bernard-cli.ts'

const CONFIG = {
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' } },
  defaultPipeline: 'main',
}
`,
  pipelines: `export default { pipelines: {
  main: {
    upstream: { start: 'plan', steps: { plan: { prompt: 'plan', onPass: 'tickets' }, tickets: { prompt: 'tickets', onPass: 'DELIVER' } } },
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } }, delivery: { graphs: { ticket: { start: 'build', steps: { build: { prompt: 'build', onPass: 'review' }, review: { gate: true, onPass: 'report' }, report: { prompt: 'report', onPass: 'DONE' } } } } },
  },
} }
`,
}

// biome-ignore lint/style/noProcessEnv: `pnpm demo:block` sets BERNARD_DEMO to print what a human types and reads
const demo = process.env.BERNARD_DEMO !== undefined

interface Invoices extends CliProject {
  quietStatus: () => Promise<string>
}

function invoices({ onTestFinished }: TestContext, ...tickets: FakeTicket[]): Invoices {
  const project = cliProject(CONFIG, onTestFinished)
  project.claude.answerTickets(...tickets)
  const quietStatus = async () => (await project.bernard(['status', 'invoices'])).stdout
  const shown = async (args: string[]): Promise<Finished> => {
    const result = await project.bernard(args)
    if (['block', 'status', 'resume'].includes(args[0] ?? '')) {
      process.stdout.write(`$ bernard ${args.join(' ')}\n${result.stdout}${result.stderr}\n`)
    }
    return result
  }
  return { ...project, quietStatus, ...(demo && { bernard: shown }) }
}

async function stalled(project: Invoices, ...waits: string[]) {
  const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])
  expect(status, output).toBe(1)
  for (const wait of waits) {
    expect(output).toContain(wait)
  }
}

async function crashedWhileBuilding02(context: TestContext): Promise<Invoices> {
  const project = invoices(context, { id: '01' }, { id: '02' })
  project.claude.hang('build', '02')
  const run = project.start(['run', 'invoices', '--foreground'])
  await run.reached(() => project.claude.started('build', '02') === 1, {
    what: 'the session of build 02',
    signals: project.signals,
  })
  const settled = ['ticket 01: waiting on a human at review', 'ticket 02: build #1 in progress']
  await run.reached(
    async () => {
      const status = await project.quietStatus()
      return settled.every((line) => status.includes(line))
    },
    { what: settled.join(', '), signals: project.signals },
  )
  await project.crash(run)
  return project
}

function humanTraced(cwd: string) {
  const runs = join(cwd, 'tmp/factory/runs')
  return readdirSync(runs)
    .flatMap((run) => {
      const { command } = JSON.parse(readFileSync(join(runs, run, 'run.json'), 'utf8'))
      return readFileSync(join(runs, run, 'events.jsonl'), 'utf8')
        .split('\n')
        .filter((line) => line.trim() !== '')
        .map((line) => JSON.parse(line))
        .filter((event) => event.type === 'human')
        .map(({ at, ticket, step, event }) => ({ at, command, ticket, step, event }))
    })
    .toSorted((a, b) => a.at.localeCompare(b.at))
    .map(({ command, ticket, step, event }) => ({ command, ticket, step, event }))
}

const unused = () => {
  throw new Error('block starts and follows no run session')
}

function runHostDrivenBy(driver: Holder | undefined): CreateRunHost {
  return async () => ({
    where: 'workspace invoices-plan',
    startRun: unused,
    attach: unused,
    driver: async () => driver,
    stop: unused,
  })
}

function blockIn(project: CliProject, createRunHost: CreateRunHost): Promise<ActorId> {
  return blockParking(project, { createRunHost, parked: [] })
}

function blockParking(
  project: CliProject,
  { createRunHost, parked }: { createRunHost: CreateRunHost; parked: string[] },
): Promise<ActorId> {
  return block({
    cwd: project.cwd,
    feature: FeatureName.parse('invoices'),
    ticket: TicketId.parse('01'),
    reason: 'x',
    resumeFlags: [],
    yes: false,
    ask: undefined,
    env: { ...testEnv(), HOME: project.root },
    adapterEnvs: [],
    createRunner: (given, { context, setup }) => {
      if (given?.type !== 'local') {
        throw new Error('the project runs on the local runner')
      }
      const runner = createLocalRunner(given, { context, setup, supervisors: { none, tmux } })
      return {
        ...runner,
        parkFeature: async (feature, park) => {
          parked.push(feature)
          await runner.parkFeature(feature, park)
        },
      }
    },
    createRecords: branchRecords,
    createTelemetry: createJsonlTelemetry,
    createTracker: async () => undefined,
    createRunHost,
    log: () => {},
  })
}

// `pnpm demo:block` prints each scenario's commands, which concurrent scenarios would interleave
const suite = demo ? describe : describe.concurrent

suite('bernard block', () => {
  it.for([
    ['without --reason', []],
    ['with a blank --reason', ['--reason', '  ']],
  ] as const)('asks for a reason, and records nothing %s', async ([, reason], context) => {
    const project = invoices(context, { id: '01' })
    await stalled(project, 'ticket 01: waiting on a human at review')
    const recorded = () => recordCommits(project.cwd, 'invoices')
    const before = { log: recorded(), status: await project.quietStatus() }

    const { status, stderr } = await project.bernard(['block', 'invoices', ...reason])

    expect(status).toBe(2)
    expect(stderr).toContain('✗ bernard block needs --reason')
    expect(recorded()).toBe(before.log)
    expect((await project.bernard(['status', 'invoices'])).stdout).toBe(before.status)
    expect(before.status).not.toContain('blocked by a human')
  })

  it('records the step a human blocked then retried a ticket at, in its record and in the trace', async (context) => {
    const project = invoices(context, { id: '01' })
    await stalled(project, 'ticket 01: waiting on a human at review')

    expect((await project.bernard(['block', 'invoices', '-t', '01', '--reason', 'x'])).status).toBe(0)
    await project.bernard(['resume', 'invoices', '-t', '01', '--retry', '--foreground'])

    const events = (recordFile(project.cwd, 'docs/features/invoices/.pipeline/01/log.jsonl') ?? '')
      .split('\n')
      .map((line) => JSON.parse(line))
      .filter((line) => line.kind === 'event')
      .map((line) => line.event)
    expect(events).toEqual([
      { type: 'block', reason: 'x', step: 'review' },
      { type: 'retry', step: 'review' },
    ])
    expect(humanTraced(project.cwd)).toEqual([
      { command: 'block', ticket: '01', step: 'review', event: 'block' },
      { command: 'resume', ticket: '01', step: 'review', event: 'retry' },
    ])
  })

  it('refuses a feature that was never run, naming the command that starts it', async (context) => {
    const { bernard } = invoices(context, { id: '01' })

    const { status, stderr } = await bernard(['block', 'invoices', '--reason', 'x'])

    expect(status).toBe(1)
    expect(stderr).toContain('feature invoices has no record to block')
    expect(stderr).toContain('`bernard run invoices` starts it')
  })

  it('parks none of the feature’s working copies when it refuses a feature that was never run', async (context) => {
    const project = invoices(context, { id: '01' })
    const parked: string[] = []

    await expect(blockParking(project, { createRunHost: runHostDrivenBy(undefined), parked })).rejects.toThrow(
      RecordError,
    )

    expect(parked).toEqual([])
  })

  it('refuses a block while another process drives the feature, naming that process', async (context) => {
    const project = invoices(context, { id: '01' })
    await stalled(project, 'ticket 01: waiting on a human at review')
    mkdirSync(join(project.cwd, 'tmp/factory/locks'), { recursive: true })
    writeFileSync(
      join(project.cwd, 'tmp/factory/locks/invoices.lock'),
      JSON.stringify({ pid: process.pid, since: new Date().toISOString() }),
    )

    const refused = await project.bernard(['block', 'invoices', '-t', '01', '--reason', 'x'])

    expect(refused.status).toBe(1)
    expect(refused.stderr).toContain(`is driven by process ${process.pid}`)
    expect(refused.stderr).toContain('stop that process, or wait for it to stall')
    expect(await project.quietStatus()).not.toContain('blocked by a human')
  })

  it('refuses a block while a run session drives the feature on the run host, naming its process, the run session and the host, and records nothing', async (context) => {
    const project = invoices(context, { id: '01' })
    await stalled(project, 'ticket 01: waiting on a human at review')
    const before = { log: recordCommits(project.cwd, 'invoices'), status: await project.quietStatus() }
    const driver = { pid: 4242, since: '2026-12-03T09:00:00.000Z' }

    const refused = blockIn(project, runHostDrivenBy(driver))

    await expect(refused).rejects.toBeInstanceOf(FeatureHeldError)
    await expect(refused).rejects.toThrow(
      'feature invoices is driven by process 4242 since 2026-12-03T09:00:00.000Z in run session run-invoices of workspace invoices-plan: `bernard attach invoices` follows it, answer it from `bernard status` once it stalls (stop it, or wait for it to stall)',
    )
    expect(recordCommits(project.cwd, 'invoices')).toBe(before.log)
    expect(await project.quietStatus()).toBe(before.status)
    if (demo) {
      const message = await refused.then(String, (error: Error) => error.message)
      process.stdout.write(`$ bernard block invoices -t 01 --reason x\n${message}\n\n`)
    }
  })

  it("refuses a block while a remote run session is driven by a process with this block's own pid", async (context) => {
    const project = invoices(context, { id: '01' })
    await stalled(project, 'ticket 01: waiting on a human at review')
    const before = recordCommits(project.cwd, 'invoices')

    const refused = blockIn(project, runHostDrivenBy({ pid: process.pid, since: '2026-12-03T09:00:00.000Z' }))

    await expect(refused).rejects.toThrow(
      `feature invoices is driven by process ${process.pid} since 2026-12-03T09:00:00.000Z`,
    )
    expect(recordCommits(project.cwd, 'invoices')).toBe(before)
  })

  it('refuses a block when the run host cannot tell whether a run session drives the feature, recording nothing', async (context) => {
    const project = invoices(context, { id: '01' })
    await stalled(project, 'ticket 01: waiting on a human at review')
    const before = recordCommits(project.cwd, 'invoices')

    const refused = blockIn(project, async () => ({
      where: 'workspace invoices-plan',
      startRun: unused,
      attach: unused,
      driver: async () => {
        throw new HolderUnknownError(
          'cannot tell whether a process drives feature invoices in workspace invoices-plan: ssh lost',
        )
      },
      stop: unused,
    }))

    await expect(refused).rejects.toBeInstanceOf(FeatureHeldError)
    await expect(refused).rejects.toThrow(
      'cannot tell whether a process drives feature invoices in workspace invoices-plan: ssh lost',
    )
    expect(recordCommits(project.cwd, 'invoices')).toBe(before)
  })

  it('refuses a block when the run host fails to answer, recording nothing', async (context) => {
    const project = invoices(context, { id: '01' })
    await stalled(project, 'ticket 01: waiting on a human at review')
    const before = recordCommits(project.cwd, 'invoices')
    const message =
      'the run session of feature invoices needs tmux, which workspace invoices-plan lacks: install it there'

    const refused = blockIn(project, async () => ({
      where: 'workspace invoices-plan',
      startRun: unused,
      attach: unused,
      driver: async () => {
        throw new RunnerError(message)
      },
      stop: unused,
    }))

    await expect(refused).rejects.toBeInstanceOf(RunnerError)
    await expect(refused).rejects.toThrow(message)
    expect(recordCommits(project.cwd, 'invoices')).toBe(before)
  })

  const goingThrough: [string, CreateRunHost][] = [
    ['when no run session drives the feature on the run host', runHostDrivenBy(undefined)],
    [
      'when the runner has no run host to follow',
      async () => {
        throw new RecordError('feature invoices has no running workspace invoices-plan')
      },
    ],
    [
      'when the run host is this checkout, whose lock the block itself holds',
      async (_, options) => processRunHost(options),
    ],
  ]

  it.for(goingThrough)('records a block %s', async ([, createRunHost], context) => {
    const project = invoices(context, { id: '01' })
    await stalled(project, 'ticket 01: waiting on a human at review')

    expect(await blockIn(project, createRunHost)).toEqual(
      ActorId.forTicket(FeatureName.parse('invoices'), TicketId.parse('01')),
    )
    expect(await project.quietStatus()).toContain('ticket 01: review blocked by a human: x')
  })

  it('parks a ticket whose step a stopped run left running, then revives it as the next attempt', async (context) => {
    const project = await crashedWhileBuilding02(context)
    const { bernard, claude } = project

    expect((await bernard(['block', 'invoices', '-t', '02', '--reason', 'x'])).status).toBe(0)
    const status = (await bernard(['status', 'invoices'])).stdout
    expect(status).toContain('ticket 02: build blocked by a human: x')
    expect(status).toContain('bernard resume invoices -C')
    expect(status).toContain('-t 02 --retry')

    claude.release('build', '02')
    const retried = await bernard(['resume', 'invoices', '-t', '02', '--retry', '--foreground'])
    expect(retried.stdout).toContain('ticket 02: waiting on a human at review')
    expect(claude.started('build', '02')).toBe(2)
    expect(recordCommits(project.cwd, 'invoices')).toContain('chore(pipeline): record build #2 of ticket 02')
  })

  it('shows a step its retry started as left by a stopped run, refuses a second retry, and runs it again on resume', async (context) => {
    const project = await crashedWhileBuilding02(context)
    const { bernard, claude } = project
    expect((await bernard(['block', 'invoices', '-t', '02', '--reason', 'x'])).status).toBe(0)
    const retrying = project.start(['resume', 'invoices', '-t', '02', '--retry', '--foreground'])
    await retrying.reached(() => claude.started('build', '02') === 2, {
      what: 'the session of build 02 #2',
      signals: project.signals,
    })
    await retrying.reached(async () => (await project.quietStatus()).includes('ticket 02: build #2 in progress'), {
      what: 'build #2 of ticket 02 in progress',
      signals: project.signals,
    })
    await project.crash(retrying)
    if (demo) {
      process.stdout.write(
        '$ bernard resume invoices -t 02 --retry\n… the run crashes in build #2, before its result is recorded\n\n',
      )
    }
    const recorded = recordCommits(project.cwd, 'invoices')

    expect((await bernard(['status', 'invoices'])).stdout).toContain(
      'ticket 02: build #2 left by a stopped run after its retry, no result recorded',
    )
    const refused = await bernard(['resume', 'invoices', '-t', '02', '--retry', '--foreground'])
    expect(refused.status).toBe(1)
    expect(refused.stderr).toContain(
      'ticket 02 waits on no human: build #2 left by a stopped run after its retry, no result recorded. `bernard resume invoices -C',
    )
    expect(refused.stderr).toContain('rejoins it when its supervisor still runs it, or runs it again')
    expect(recordCommits(project.cwd, 'invoices')).toBe(recorded)

    claude.release('build', '02')
    const resumed = await bernard(['resume', 'invoices', '--foreground'])
    expect(resumed.stdout).toContain('ticket 02: waiting on a human at review')
    expect(claude.started('build', '02')).toBe(3)
    expect(recordCommits(project.cwd, 'invoices')).toContain(
      'chore(pipeline): record the crash of build #2 of ticket 02',
    )
  })

  it('leaves a blocked ticket parked on resume, starting no session, and refuses a second block', async (context) => {
    const { bernard, claude } = await crashedWhileBuilding02(context)
    expect((await bernard(['block', 'invoices', '-t', '02', '--reason', 'x'])).status).toBe(0)

    expect((await bernard(['block', 'invoices', '-t', '02', '--reason', 'y'])).stderr).toContain(
      'ticket 02 is already blocked',
    )
    const resumed = await bernard(['resume', 'invoices', '--foreground'])
    expect(resumed.status).toBe(1)
    expect(resumed.stdout).toContain('ticket 02: build blocked by a human: x')
    expect(claude.started('build', '02')).toBe(1)
  })

  it('parks the upstream step with the feature, and retries it', async (context) => {
    const project = invoices(context, { id: '01' })
    const { bernard, claude } = project
    claude.block('tickets')
    await stalled(project, 'the feature: tickets waiting for a retry: stuck')

    expect((await bernard(['block', 'invoices', '--reason', 'wait for the design'])).status).toBe(0)
    const status = await bernard(['status', 'invoices'])
    expect(status.stderr).toBe('')
    expect(status.stdout).toContain('the feature: tickets blocked by a human: wait for the design')

    claude.unblock('tickets')
    const retried = await bernard(['resume', 'invoices', '--retry', '--foreground'])
    expect(claude.started('tickets')).toBe(2)
    expect(claude.started('plan')).toBe(1)
    expect(retried.stdout).toContain('ticket 01: waiting on a human at review')
  })

  it('parks the tickets waiting at a gate and shows the feature block, but not on those blocked by hand', async (context) => {
    const project = invoices(context, { id: '01' }, { id: '02' }, { id: '03' }, { id: '04', dependsOn: ['01'] })
    const { bernard } = project
    await stalled(project, 'ticket 03: waiting on a human at review')

    expect((await bernard(['block', 'invoices', '-t', '03', '--reason', 'by hand'])).status).toBe(0)
    expect((await bernard(['block', 'invoices', '--reason', 'freeze'])).status).toBe(0)
    const status = (await bernard(['status', 'invoices'])).stdout
    expect(status).toMatch(/the feature: tickets blocked by a human: freeze/)
    expect(status).toMatch(/ticket 01: review blocked by a human: freeze/)
    expect(status).toMatch(/ticket 02: review blocked by a human: freeze/)
    expect(status).toMatch(/ticket 03: review blocked by a human: by hand/)
    expect(status).toMatch(/ticket 04: not started, after 01/)

    const retried = await bernard(['resume', 'invoices', '--retry', '--foreground'])
    expect(retried.stdout).toContain('ticket 01: waiting on a human at review')
    expect(retried.stdout).toContain('ticket 02: waiting on a human at review')
    expect(retried.stdout).toContain('ticket 03: review blocked by a human: by hand')
  })
})
