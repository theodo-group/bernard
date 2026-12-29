import { describe, expect, it, type TestContext } from 'vitest'
import { type CliProject, cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { recordFile } from '#cli-test/helpers/records/records-on-remote.ts'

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
    scopes: { build: { write: ['src/**'] } },
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } }, delivery: { graphs: { ticket: { start: 'build', maxFailures: 0, steps: { build: { prompt: 'build', onPass: 'review' }, review: { gate: true, onPass: 'ticket-report' }, 'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } } } } } },
  },
} }
`,
}

const RECORD = 'docs/features/invoices/.pipeline/01'

async function parkedBlocked({ onTestFinished }: TestContext): Promise<CliProject> {
  const project = cliProject(CONFIG, onTestFinished)
  project.claude.answerTickets({ id: '01' })
  project.claude.block('build')
  const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])
  expect(status, output).toBe(1)
  expect(output).toContain('ticket 01  build waiting for a retry')
  return project
}

const log = (project: CliProject) => recordFile(project.cwd, `${RECORD}/log.jsonl`) ?? ''

describe('bernard resume --retry --from', { timeout: 120_000 }, () => {
  it('runs the step it names again, recording the retry with its from', async (context) => {
    const project = await parkedBlocked(context)
    const parked = project.git('rev-parse', 'ticket/invoices-01')
    project.claude.unblock('build')

    const retried = await project.bernard([
      'resume',
      'invoices',
      '-t',
      '01',
      '--retry',
      '--from',
      'build',
      '--foreground',
    ])

    expect(retried.status, retried.output).toBe(1)
    expect(retried.stdout).toContain('ticket 01  waiting on a human at review')
    expect(project.claude.started('build', '01')).toBe(2)
    expect(log(project)).toContain('"from":"build"')
    expect(
      project.git('merge-base', '--is-ancestor', parked, 'ticket/invoices-01'),
      'the branch kept its commits',
    ).toBe('')
  })

  it('refuses a step the ticket cannot be retried from, naming the steps it can, and records nothing', async (context) => {
    const project = await parkedBlocked(context)
    const before = log(project)

    const refused = await project.bernard([
      'resume',
      'invoices',
      '-t',
      '01',
      '--retry',
      '--from',
      'review',
      '--foreground',
    ])

    expect(refused.status).toBe(1)
    expect(refused.stderr).toContain('review is no run step of ticket: it has build')
    expect(log(project)).toBe(before)
    expect(project.claude.started('build', '01')).toBe(1)
  })

  it('refuses --from without --retry', async (context) => {
    const project = await parkedBlocked(context)

    const refused = await project.bernard(['resume', 'invoices', '-t', '01', '--from', 'build', '--foreground'])

    expect(refused.status).toBe(2)
    expect(refused.stderr).toContain('--from belongs to --retry')
  })
})
