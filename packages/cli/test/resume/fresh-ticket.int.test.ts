import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, type TestContext } from 'vitest'
import { cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { recordCommits, recordFile } from '#cli-test/helpers/records/records-on-remote.ts'
import { killRunServer } from '#cli-test/helpers/runs/run-sessions.ts'
import { stoppedWhileBuilding } from '#cli-test/helpers/runs/stopped-run.ts'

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
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } }, delivery: { graphs: { ticket: { start: 'build', steps: { build: { prompt: 'build', onPass: 'review' }, review: { gate: true, onPass: 'ticket-report' }, 'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } } } } } },
  },
} }
`,
}

const PARKING = {
  config: CONFIG.config,
  pipelines: `export default { pipelines: {
  main: {
    upstream: { start: 'plan', steps: { plan: { prompt: 'plan', onPass: 'tickets' }, tickets: { prompt: 'tickets', onPass: 'DELIVER' } } },
    scopes: { build: { write: ['src/**'] } },
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } }, delivery: { graphs: { ticket: { start: 'build', maxFailures: 0, steps: { build: { prompt: 'build', onPass: 'review' }, review: { gate: true, onPass: 'ticket-report' }, 'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } } } } } },
  },
} }
`,
}

async function parked({ onTestFinished }: TestContext, ...tickets: { id: string; dependsOn?: string[] }[]) {
  const project = cliProject(PARKING, onTestFinished)
  project.claude.answerTickets(...tickets)
  project.claude.write('build', { path: '.github/workflows/x.yml', content: 'name: ci\n' })
  const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])
  expect(status, output).toBe(1)
  expect(output).toContain('ticket 01  build waiting for a retry: wrote outside its write scope')
  return withProbes(project)
}

function withProbes(project: ReturnType<typeof cliProject>) {
  const head = (branch: string) => project.git('rev-parse', branch)
  const worktree = (ticket: string) => join(project.cwd, 'tmp/factory/worktrees', `invoices-${ticket}`)
  const log = (ticket: string) => recordFile(project.cwd, `docs/features/invoices/.pipeline/${ticket}/log.jsonl`)
  const status = async () => (await project.bernard(['status', 'invoices'])).stdout
  return { ...project, head, worktree, log, status }
}

async function atReview({ onTestFinished }: TestContext) {
  const project = cliProject(CONFIG, onTestFinished)
  project.claude.answerTickets({ id: '01' }, { id: '02' })
  project.claude.write('build', { path: 'built.txt', content: 'built\n' })
  const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])
  expect(status, output).toBe(1)
  return withProbes(project)
}

describe.concurrent('bernard run -t <ticket> --fresh', () => {
  it('resets one ticket to its base and restarts it at its graph start, leaving the others and the earlier attempts alone', async (context) => {
    const project = await atReview(context)
    const { bernard, claude } = project
    const sibling = { branch: project.head('ticket/invoices-02'), worktree: existsSync(project.worktree('02')) }
    const siblingLog = project.log('02')
    const siblingBuilds = claude.started('build', '02')
    const earlier = project.log('01')
    expect(sibling.worktree).toBe(true)
    claude.hang('build', '01')

    const fresh = project.start(['run', 'invoices', '-t', '01', '--fresh', '--foreground'])
    await fresh.reached(() => claude.started('build', '01') === 2, {
      what: 'the second build of 01',
      signals: project.signals,
    })

    expect(project.head('ticket/invoices-01')).toBe(project.head('feat/invoices'))
    expect(project.git('-C', project.worktree('01'), 'rev-parse', 'HEAD')).toBe(project.head('feat/invoices'))
    expect(project.head('ticket/invoices-02')).toBe(sibling.branch)
    expect(existsSync(join(project.worktree('02'), 'built.txt'))).toBe(true)
    expect(project.log('02')).toBe(siblingLog)
    const lines = project.log('01') ?? ''
    expect(lines.startsWith(earlier ?? 'missing')).toBe(true)
    expect(lines).toContain('"type":"fresh"')
    expect(lines.indexOf('"type":"fresh"')).toBeGreaterThan(lines.indexOf('"step":"build"'))

    await fresh.reached(async () => (await project.status()).includes('ticket 01  build #2 in progress'), {
      what: 'the second build of 01 on the remote',
      signals: project.signals,
    })
    claude.release('build', '01')
    await fresh.reached(async () => (await project.status()).includes('ticket 01  waiting on a human at review'), {
      what: 'ticket 01 back at review',
      signals: project.signals,
    })
    expect(recordCommits(project.cwd, 'invoices')).toContain('chore(pipeline): record build #2 of ticket 01')
    expect(claude.started('build', '02')).toBe(siblingBuilds)
    const status = await bernard(['status', 'invoices'])
    expect(status.stdout).toContain('ticket 02  waiting on a human at review')
  })

  it('starts one ticket afresh in the run session, leaving the sibling and the feature record alone', async (context) => {
    const project = await atReview(context)
    context.onTestFinished(() => killRunServer(project.cwd))
    const sibling = { branch: project.head('ticket/invoices-02'), log: project.log('02') }
    const featureRecord = recordFile(project.cwd, 'docs/features/invoices/.pipeline/feature/log.jsonl')

    const started = await project.bernard(['run', 'invoices', '-t', '01', '--fresh'])
    expect(started.status, started.output).toBe(0)
    const attached = await project.bernard(['attach', 'invoices'])

    expect(attached.status, attached.output).toBe(1)
    expect(attached.stdout).toContain('ticket 01: fresh sent from the command line')
    expect(project.claude.started('build', '01')).toBe(2)
    expect(project.head('ticket/invoices-02')).toBe(sibling.branch)
    expect(project.log('02')).toBe(sibling.log)
    expect(
      recordFile(project.cwd, 'docs/features/invoices/.pipeline/feature/log.jsonl')?.startsWith(
        featureRecord ?? 'missing',
      ),
    ).toBe(true)
    expect(project.log('01')).toContain('"type":"fresh"')
  })

  it('aborts the attempt a resumed run started again, and records the crash of the stopped run only', async (context) => {
    const project = await stoppedWhileBuilding(context, { supervisor: 'none' })
    const { claude } = project
    expect(claude.started('build', '01')).toBe(1)

    const fresh = project.start(['run', 'invoices', '-t', '01', '--fresh', '--foreground'])
    const log = () => recordFile(project.cwd, 'docs/features/invoices/.pipeline/01/log.jsonl') ?? ''
    await fresh.reached(() => log().includes('"type":"fresh"'), {
      what: 'the fresh line of 01',
      signals: project.signals,
    })
    const lines = log().split('\n')
    const crashes = lines.filter((line) => line.includes('"kind":"crash"'))
    // Warning: a fresh start sent before the rejoin of build #1 settles aborts it, and an aborted step records no crash.
    expect(crashes.length).toBeLessThanOrEqual(1)
    expect(crashes.every((line) => line.includes('"attempt":1,'))).toBe(true)
    expect(lines.some((line) => line.includes('"type":"fresh"'))).toBe(true)
    await fresh.reached(() => claude.started('build', '01') >= 2, {
      what: 'the fresh build of 01 in claude',
      signals: project.signals,
    })
  })

  it('is replayed by a new process, and by status, without running a step again', async (context) => {
    const project = await atReview(context)
    const { claude } = project
    const fresh = await project.bernard(['run', 'invoices', '-t', '01', '--fresh', '--foreground'])
    expect(fresh.status, fresh.output).toBe(1)
    expect(claude.started('build', '01')).toBe(2)
    const status = await project.status()

    const resumed = await project.bernard(['resume', 'invoices', '--foreground'])

    expect(resumed.status, resumed.output).toBe(1)
    expect(claude.started('build', '01')).toBe(2)
    expect(await project.status()).toBe(status)
    expect(status).toContain('ticket 01  waiting on a human at review')
  })

  it('is refused while another process drives the feature, and changes nothing', async (context) => {
    const project = await atReview(context)
    const before = { log: project.log('01'), head: project.head('ticket/invoices-01') }
    mkdirSync(join(project.cwd, 'tmp/factory/locks'), { recursive: true })
    writeFileSync(
      join(project.cwd, 'tmp/factory/locks/invoices.lock'),
      JSON.stringify({ pid: process.pid, since: new Date().toISOString() }),
    )

    const refused = await project.bernard(['run', 'invoices', '-t', '01', '--fresh', '--foreground'])

    expect(refused.status).toBe(1)
    expect(refused.stderr).toContain(`is driven by process ${process.pid}`)
    expect(project.log('01')).toBe(before.log)
    expect(project.head('ticket/invoices-01')).toBe(before.head)
    expect(existsSync(project.worktree('01'))).toBe(true)
  })

  it('refuses a feature with no record', async ({ onTestFinished }) => {
    const project = cliProject(CONFIG, onTestFinished)

    const refused = await project.bernard(['run', 'invoices', '-t', '01', '--fresh', '--foreground'])

    expect(refused.status).toBe(1)
    expect(refused.stderr).toContain('feature invoices has no record to resume')
  })

  it('refuses a ticket the record does not hold, and nothing changes', async (context) => {
    const project = await atReview(context)
    const before = project.log('01')

    const refused = await project.bernard(['run', 'invoices', '-t', '09', '--fresh', '--foreground'])

    expect(refused.status).toBe(1)
    expect(refused.stderr).toContain('holds no ticket 09')
    expect(project.log('01')).toBe(before)
    expect(existsSync(project.worktree('01'))).toBe(true)
  })

  it('sends a parked ticket back to its first step and keeps its earlier step folders', async (context) => {
    const project = await parked(context, { id: '01' }, { id: '02' })
    const { claude } = project
    const sibling = { branch: project.head('ticket/invoices-02'), log: project.log('02') }
    const earlier = recordFile(project.cwd, 'docs/features/invoices/.pipeline/01/build-1/out-of-scope.patch')
    expect(earlier).toContain('x.yml')
    expect(await project.status()).toContain('ticket 01  build waiting for a retry')
    writeFileSync(join(project.worktree('01'), 'stale.txt'), 'left over\n')
    claude.hang('build', '01')

    const fresh = project.start(['run', 'invoices', '-t', '01', '--fresh', '--foreground'])
    await fresh.reached(() => claude.started('build', '01') === 2, {
      what: 'the second build of 01',
      signals: project.signals,
    })

    expect(existsSync(join(project.worktree('01'), 'stale.txt'))).toBe(false)
    expect(project.head('ticket/invoices-01')).toBe(project.head('feat/invoices'))
    await fresh.reached(async () => !(await project.status()).includes('ticket 01  build waiting for a retry'), {
      what: 'status to stop showing ticket 01 as parked',
      signals: project.signals,
    })
    expect(project.head('ticket/invoices-02')).toBe(sibling.branch)
    expect(project.log('02')).toBe(sibling.log)
    expect(recordFile(project.cwd, 'docs/features/invoices/.pipeline/01/build-1/out-of-scope.patch')).toBe(earlier)
    claude.release('build', '01')
    await fresh.reached(async () => (await project.status()).includes('ticket 01  build waiting for a retry'), {
      what: 'the second build of 01 parked',
      signals: project.signals,
    })
    expect(recordFile(project.cwd, 'docs/features/invoices/.pipeline/01/build-2/out-of-scope.patch')).toContain('x.yml')
    expect(recordFile(project.cwd, 'docs/features/invoices/.pipeline/01/build-1/out-of-scope.patch')).toBe(earlier)
  })

  it('sends the parked ticket back while its sibling keeps its commits and its working copy', async ({
    onTestFinished,
  }) => {
    const project = withProbes(cliProject(PARKING, onTestFinished))
    const { claude } = project
    claude.answerTickets({ id: '01' }, { id: '02' })
    claude.write('build', { path: 'src/built.txt', content: 'built\n' })
    const built = await project.bernard(['run', 'invoices', '--foreground'])
    expect(built.status, built.output).toBe(1)
    claude.write('build', { path: '.github/workflows/x.yml', content: 'name: ci\n' })
    const parkedAgain = await project.bernard(['run', 'invoices', '-t', '01', '--fresh', '--foreground'])
    expect(parkedAgain.status, parkedAgain.output).toBe(1)
    const status = await project.status()
    expect(status).toContain('ticket 01  build waiting for a retry')
    expect(status).toContain('ticket 02  waiting on a human at review')
    const sibling = { branch: project.head('ticket/invoices-02'), log: project.log('02') }
    expect(existsSync(join(project.worktree('02'), 'src/built.txt'))).toBe(true)
    claude.hang('build', '01')

    const fresh = project.start(['run', 'invoices', '-t', '01', '--fresh', '--foreground'])
    await fresh.reached(() => claude.started('build', '01') === 3, {
      what: 'the third build of 01',
      signals: project.signals,
    })

    expect(project.head('ticket/invoices-01')).toBe(project.head('feat/invoices'))
    expect(project.head('ticket/invoices-02')).toBe(sibling.branch)
    expect(existsSync(join(project.worktree('02'), 'src/built.txt'))).toBe(true)
    expect(project.log('02')).toBe(sibling.log)
    await fresh.reached(async () => !(await project.status()).includes('ticket 01  build waiting for a retry'), {
      what: 'status to stop showing ticket 01 as parked',
      signals: project.signals,
    })
    claude.release('build', '01')
    await fresh.reached(async () => (await project.status()).includes('ticket 01  build waiting for a retry'), {
      what: 'the build of 01 parked again',
      signals: project.signals,
    })
  })

  it('refuses a ticket that is done, naming it, and changes nothing', async (context) => {
    const project = await atReview(context)
    const approved = await project.bernard(['resume', 'invoices', '-t', '01', '--approve', '--foreground'])
    expect(approved.status, approved.output).toBe(1)
    const before = { log: project.log('01'), head: project.head('ticket/invoices-01') }

    const refused = await project.bernard(['run', 'invoices', '-t', '01', '--fresh', '--foreground'])

    expect(refused.status).toBe(1)
    expect(refused.stderr).toContain('ticket 01 is DONE')
    expect(project.log('01')).toBe(before.log)
    expect(project.head('ticket/invoices-01')).toBe(before.head)
  })

  it('refuses a ticket that has not started, naming it, and changes nothing', async (context) => {
    const project = await parked(context, { id: '01' }, { id: '02', dependsOn: ['01'] })
    const before = { log: project.log('01'), head: project.head('ticket/invoices-01') }

    const refused = await project.bernard(['run', 'invoices', '-t', '02', '--fresh', '--foreground'])

    expect(refused.status).toBe(1)
    expect(refused.stderr).toContain('ticket 02 has not started')
    expect(project.log('01')).toBe(before.log)
    expect(project.head('ticket/invoices-01')).toBe(before.head)
    expect(existsSync(project.worktree('01'))).toBe(true)
  })
})
