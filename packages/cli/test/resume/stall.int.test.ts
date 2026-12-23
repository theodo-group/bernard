import { describe, expect, it } from 'vitest'
import { cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { stepEnds } from '#cli-test/helpers/records/trace.ts'

const config = (graph: string, pipeline = '') => ({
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
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } }, delivery: { graphs: { ticket: ${graph} } },${pipeline}
  },
} }
`,
})

const GATED = config(
  `{ start: 'build', steps: { build: { prompt: 'build', onPass: 'review' }, review: { gate: true, onPass: 'report' }, report: { prompt: 'report', onPass: 'DONE' } } }`,
)

const SELF_MERGING = config(
  `{ start: 'build', steps: { build: { prompt: 'build', onPass: 'pull-request' }, 'pull-request': { prompt: 'pull-request', onPass: 'report' }, report: { prompt: 'report', onPass: 'DONE' } } }`,
)

const QUICK_TO_STOP = config(
  `{ start: 'build', steps: { build: { prompt: 'build', onPass: 'review' }, review: { gate: true, onPass: 'report' }, report: { prompt: 'report', onPass: 'DONE' } } }`,
  "\n      maxSilence: '2s',",
)

describe.concurrent('a run that stalls', { timeout: 120_000 }, () => {
  it('stalls within seconds once every ticket waits at its gate', async ({ onTestFinished }) => {
    const project = cliProject(GATED, onTestFinished)
    const run = project.start(['run', 'invoices', '--foreground'])
    await run.until(() => project.claude.started('build', '01') === 1, {
      what: 'the session of build 01',
      timeout: 60_000,
    })
    const building = Date.now()

    const { code } = await run.closed

    expect(code, run.output()).toBe(1)
    expect(run.output()).toContain('ticket 01  waiting on a human at review')
    expect(Date.now() - building, run.output()).toBeLessThan(10_000)
  })

  it('carries on from the event it sends, delivering the feature the approval of its last gate ends', async ({
    onTestFinished,
  }) => {
    const project = cliProject(GATED, onTestFinished)
    expect((await project.bernard(['run', 'invoices', '--foreground'])).status).toBe(1)

    const { status, output } = await project.bernard(['resume', 'invoices', '-t', '01', '--approve', '--foreground'])

    expect(status, output).toBe(0)
    expect(output).toContain('ticket 01: DONE')
    expect(output).toContain('feature delivered')
  })

  it('starts the ticket the landing of its dependency unblocks, rather than stall', async ({ onTestFinished }) => {
    const project = cliProject(SELF_MERGING, onTestFinished)
    project.claude.answerTickets({ id: '01' }, { id: '02', dependsOn: ['01'] })

    const { output } = await project.bernard(['run', 'invoices', '--foreground'])

    expect(output).toContain('ticket 02: DONE')
  })

  it('runs again the step a stopped run left running, and stalls only once it waits at the gate', async ({
    onTestFinished,
  }) => {
    const project = cliProject(GATED, onTestFinished)
    project.claude.hang('build', '01')
    const run = project.start(['run', 'invoices', '--foreground'])
    await run.until(() => project.claude.started('build', '01') === 1, {
      what: 'the session of build 01',
      timeout: 60_000,
    })
    await run.until(
      async () => (await project.bernard(['status', 'invoices'])).stdout.includes('ticket 01    build #1 in progress'),
      { what: 'build #1 of ticket 01 in progress', timeout: 60_000 },
    )
    await project.crash(run)
    project.claude.release('build', '01')

    const { status, output } = await project.bernard(['resume', 'invoices', '--foreground'])

    expect(status, output).toBe(1)
    expect(output).toContain('ticket 01  waiting on a human at review')
    expect(project.claude.started('build', '01')).toBe(2)
  })
})

describe('a session that stays silent', { timeout: 120_000 }, () => {
  it('is stopped as a crash that names the silence, and its step runs again', async ({ onTestFinished }) => {
    const project = cliProject(QUICK_TO_STOP, onTestFinished)
    project.claude.silence('build', '01')

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])

    expect(status, output).toBe(1)
    expect(output).toContain('the session wrote nothing for 2 s')
    expect(output).toContain('ticket 01  waiting on a human at review')
    expect(project.claude.started('build', '01')).toBe(2)
    const [silent] = project.claude.pids('build', '01')
    expect(() => process.kill(silent ?? 0, 0)).toThrow()
  })

  it('writes the crash of a silent session once, as its runner told it', async ({ onTestFinished }) => {
    const project = cliProject(QUICK_TO_STOP, onTestFinished)
    project.claude.silence('build', '01')

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])

    expect(status, output).toBe(1)
    expect(output.match(/crashed.*the session wrote nothing/g)).toHaveLength(1)
    const ends = stepEnds(project.cwd, 'build').filter((event) => event.attempt === 1)
    expect(ends).toHaveLength(1)
    expect(ends[0]?.error).toContain('the session wrote nothing')
  })
})
