import { execFileSync, spawn, spawnSync } from 'node:child_process'
import {
  chmodSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
  writeSync,
} from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, type TestContext } from 'vitest'
import { type CliProject, cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { recordFile } from '#cli-test/helpers/records/records-on-remote.ts'
import type { Started } from '#cli-test/helpers/runs/bernard-cli.ts'

const GATED = {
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
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } },
    delivery: { graphs: { ticket: { start: 'build', steps: { build: { prompt: 'build', onPass: 'review' }, review: { gate: true, onPass: 'ticket-report' }, 'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } } } } } },
  },
} }
`,
}

const INBOX = 'tmp/factory/inbox/invoices'

const inboxFiles = (project: CliProject) =>
  existsSync(join(project.cwd, INBOX))
    ? readdirSync(join(project.cwd, INBOX)).filter((name) => name.endsWith('.json'))
    : []

const eventLines = (project: CliProject, ticket: string) =>
  (recordFile(project.cwd, `docs/features/invoices/.pipeline/${ticket}/log.jsonl`) ?? '')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line))
    .filter((line) => line.kind === 'event')

async function waitingWhileDriven(
  finished: TestContext['onTestFinished'],
): Promise<{ project: CliProject; run: Started; pid: number }> {
  const project = cliProject(GATED, finished)
  project.claude.answerTickets({ id: '01' }, { id: '02' })
  project.claude.hang('build', '02')
  const run = project.start(['run', 'invoices', '--foreground'])
  await run.reached(
    async () =>
      project.claude.started('build', '02') === 1 &&
      (await project.bernard(['status', 'invoices'])).stdout.includes('ticket 01  waiting on a human at review'),
    { what: 'ticket 01 at its gate while build 02 runs', signals: project.signals },
  )
  return { project, run, pid: run.child.pid ?? 0 }
}

describe.concurrent("a gate's answer to a feature another process drives", () => {
  it('is written to the inbox, naming its ticket and gate step, and the driving process sends it as resume would', async (context) => {
    const { project, run, pid } = await waitingWhileDriven(context.onTestFinished)
    // The run is paused so that the answer is read before the run takes it.
    run.child.kill('SIGSTOP')
    const answered = await project.bernard(['resume', 'invoices', '-t', '01', '--approve'])
    const files = inboxFiles(project)
    const written = files.map((file) => JSON.parse(readFileSync(join(project.cwd, INBOX, file), 'utf8')))
    run.child.kill('SIGCONT')

    expect(answered.status, answered.output).toBe(0)
    expect(answered.stdout).toContain(`✓ answer sent to process ${pid}, which drives feature invoices`)
    expect(files).toEqual([expect.stringMatching(/^\d{13}-[0-9a-f]{8}\.json$/)])
    expect(written).toEqual([{ feature: 'invoices', ticket: '01', step: 'review', event: { type: 'gate.approved' } }])
    await run.reached(() => run.output().includes('ticket 01: DONE'), { what: 'ticket 01 done', signals: [] })
    expect(run.output()).toContain('ticket 01: gate.approved sent from the command line')
    expect(project.claude.started('build', '02')).toBe(1)
    expect(run.output()).not.toContain('ticket 02: DONE')
    expect(inboxFiles(project)).toEqual([])
    await run.reached(() => eventLines(project, '01').length > 0, {
      what: 'the approval recorded',
      signals: project.signals,
    })
    expect(eventLines(project, '01')).toEqual([
      { at: expect.any(String), kind: 'event', event: { type: 'gate.approved' } },
    ])
  })

  it('replays an answer taken from the inbox as the state the driving process left', async (context) => {
    const { project, run } = await waitingWhileDriven(context.onTestFinished)
    expect((await project.bernard(['resume', 'invoices', '-t', '01', '--approve'])).status).toBe(0)
    await run.reached(() => eventLines(project, '01').length > 0, {
      what: 'the approval recorded',
      signals: project.signals,
    })

    await project.crash(run)
    project.claude.release('build', '02')
    const replayed = await project.bernard(['resume', 'invoices', '--foreground'])

    expect(replayed.status, replayed.output).toBe(1)
    expect(replayed.output).toContain('ticket 01: DONE')
    expect(replayed.output).toContain('ticket 02  waiting on a human at review')
    expect(replayed.output).not.toContain('ticket 01  waiting on a human')
  })

  it('refuses a second answer to a gate that no longer waits, saying why and writing nothing', async (context) => {
    const { project, run } = await waitingWhileDriven(context.onTestFinished)
    expect((await project.bernard(['resume', 'invoices', '-t', '01', '--approve'])).status).toBe(0)
    await run.reached(async () => (await project.bernard(['status', 'invoices'])).stdout.includes('ticket 01  DONE'), {
      what: 'ticket 01 done on the remote',
      signals: project.signals,
    })

    const again = await project.bernard(['resume', 'invoices', '-t', '01', '--approve'])

    expect(again.status, again.output).toBe(1)
    expect(again.stderr).toContain('✗ ticket 01 waits on no human')
    expect(inboxFiles(project)).toEqual([])
  })

  it('is dropped, saying so, when a signal stops the run before it takes it, so that no later run does', async (context) => {
    const { project, run } = await waitingWhileDriven(context.onTestFinished)
    const answer = { feature: 'invoices', ticket: '02', step: 'review', event: { type: 'gate.approved' } }
    mkdirSync(join(project.cwd, INBOX), { recursive: true })

    writeFileSync(join(project.cwd, INBOX, '1765000000100-aaaa.json'), JSON.stringify(answer))
    run.child.kill('SIGTERM')
    await run.closed

    expect(run.output()).toContain('answer 1765000000100-aaaa dropped: the run ended before it took it')
    expect(readdirSync(join(project.cwd, INBOX))).toEqual(['closed'])
  })

  it('is refused while `bernard block` holds the feature, which takes no answer, writing nothing', async (context) => {
    const project = cliProject(GATED, context.onTestFinished)
    project.claude.answerTickets({ id: '01' }, { id: '02' })
    expect((await project.bernard(['run', 'invoices', '--foreground'])).status).toBe(1)
    rmSync(join(project.cwd, INBOX), { recursive: true, force: true })
    const pushing = join(project.root, 'pushing')
    const release = join(project.root, 'release')
    execFileSync('mkfifo', [release])
    // WARNING: opened for both ends, so that neither side's open blocks, and closed with the test, which ends the hook's read.
    const releasing = openSync(release, 'r+')
    context.onTestFinished(() => closeSync(releasing))
    const hook = join(project.root, 'origin.git/hooks/pre-receive')
    writeFileSync(hook, `#!/bin/sh\ntouch '${pushing}'\nread -r _ < '${release}'\nexit 0\n`)
    chmodSync(hook, 0o755)
    const blocking = project.start(['block', 'invoices', '-t', '02', '--reason', 'wait for the design'])
    await blocking.reached(() => existsSync(pushing), { what: 'the push of the block', signals: [project.root] })

    const answered = await project.bernard(['resume', 'invoices', '-t', '01', '--approve'])
    const files = inboxFiles(project)
    writeSync(releasing, '\n')
    await blocking.closed

    expect(answered.status, answered.output).toBe(1)
    expect(answered.stderr).toContain(`✗ feature invoices is driven by process ${blocking.child.pid}`)
    expect(files).toEqual([])
  })

  it('lets a retry run a parked ticket again while the step of another ticket goes on', async (context) => {
    const project = cliProject(GATED, context.onTestFinished)
    project.claude.answerTickets({ id: '01' }, { id: '02' })
    project.claude.block('build')
    project.claude.hang('build', '02')
    const run = project.start(['run', 'invoices', '--foreground'])
    await run.reached(
      async () =>
        project.claude.started('build', '02') === 1 &&
        (await project.bernard(['status', 'invoices'])).stdout.includes('ticket 01  build waiting for a retry'),
      { what: 'ticket 01 parked while build 02 runs', signals: project.signals },
    )
    project.claude.unblock('build')

    const retried = await project.bernard(['resume', 'invoices', '-t', '01', '--retry'])

    expect(retried.status, retried.output).toBe(0)
    expect(retried.stdout).toContain(`✓ answer sent to process ${run.child.pid}, which drives feature invoices`)
    await run.reached(
      async () =>
        (await project.bernard(['status', 'invoices'])).stdout.includes('ticket 01  waiting on a human at review'),
      { what: 'ticket 01 past its retried build', signals: project.signals },
    )
    expect(run.output()).toContain('ticket 01: retry sent from the command line')
    expect(project.claude.started('build', '02')).toBe(1)
    expect(inboxFiles(project)).toEqual([])
    expect(eventLines(project, '01')).toEqual([
      { at: expect.any(String), kind: 'event', event: { type: 'retry', step: 'build' } },
    ])
  })

  it.for([
    { flag: '--allow', args: ['--allow', 'src/**'] },
    { flag: '--answer', args: ['--answer', 'q1=yes'] },
  ])('refuses $flag as long as the process drives the feature', async ({ args }, context) => {
    const { project, pid } = await waitingWhileDriven(context.onTestFinished)

    const refused = await project.bernard(['resume', 'invoices', '-t', '01', ...args])

    expect(refused.status, refused.output).toBe(1)
    expect(refused.stderr).toContain(`✗ feature invoices is driven by process ${pid}`)
    expect(inboxFiles(project)).toEqual([])
  })

  it('refuses an answer to a ticket that waits at no gate, saying why and writing nothing', async (context) => {
    const { project } = await waitingWhileDriven(context.onTestFinished)

    const refused = await project.bernard(['resume', 'invoices', '-t', '02', '--approve'])

    expect(refused.status, refused.output).toBe(1)
    expect(refused.stderr).toContain('✗ ticket 02 waits on no human: build #1 in progress')
    expect(inboxFiles(project)).toEqual([])
  })

  it('refuses an answer while the driving process has no ticket yet, saying why and writing nothing', async (context) => {
    const project = cliProject(GATED, context.onTestFinished)
    project.claude.hang('plan')
    const run = project.start(['run', 'invoices', '--foreground'])
    await run.reached(
      async () =>
        project.claude.started('plan') === 1 &&
        (await project.bernard(['status', 'invoices'])).stdout.includes('plan #1 in progress'),
      { what: 'the plan step running on the remote', signals: project.signals },
    )

    const refused = await project.bernard(['resume', 'invoices', '-t', '01', '--approve'])

    expect(refused.status, refused.output).toBe(1)
    expect(refused.stderr).toContain('✗ feature invoices has no tickets yet')
    expect(inboxFiles(project)).toEqual([])
  })

  it('refuses an answer to a feature a process holds but that has no record yet, writing nothing', async (context) => {
    const project = cliProject(GATED, context.onTestFinished)
    const holder = spawn('sleep', ['3600'])
    context.onTestFinished(() => void holder.kill())
    mkdirSync(join(project.cwd, 'tmp/factory/locks'), { recursive: true })
    writeFileSync(
      join(project.cwd, 'tmp/factory/locks/invoices.lock'),
      JSON.stringify({ pid: holder.pid, since: new Date().toISOString() }),
    )

    const refused = await project.bernard(['resume', 'invoices', '--approve'])

    expect(refused.status, refused.output).toBe(1)
    expect(refused.stderr).toContain('✗ feature invoices has no record yet: nothing waits on an answer')
    expect(inboxFiles(project)).toEqual([])
  })
})

describe("a gate's answer once the process that drove the feature is gone", () => {
  it('is sent by resume itself, with no inbox, when the lock names a dead process', async ({ onTestFinished }) => {
    const project = cliProject(GATED, onTestFinished)
    expect((await project.bernard(['run', 'invoices', '--foreground'])).status).toBe(1)
    mkdirSync(join(project.cwd, 'tmp/factory/locks'), { recursive: true })
    const dead = spawnSync('true').pid
    writeFileSync(
      join(project.cwd, 'tmp/factory/locks/invoices.lock'),
      JSON.stringify({ pid: dead, since: new Date().toISOString() }),
    )

    const { status, output } = await project.bernard(['resume', 'invoices', '-t', '01', '--approve', '--foreground'])

    expect(status, output).toBe(0)
    expect(output).toContain('ticket 01: gate.approved sent from the command line')
    expect(output).toContain('feature delivered')
    expect(inboxFiles(project)).toEqual([])
  })
})
