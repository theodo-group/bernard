import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { traceOf } from '#cli-test/helpers/records/trace.ts'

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
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } },
    delivery: {
      graphs: {
        ticket: {
          description: 'Checked by two lanes at once.',
          start: 'checks',
          steps: { checks: { parallel: ['audit', 'inspect'], onPass: 'ticket-report' }, audit: { prompt: 'audit' }, inspect: { prompt: 'inspect' }, 'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } } },
        },
        plain: { description: 'Built in one step.', start: 'build', steps: { build: { prompt: 'build', onPass: 'ticket-report' }, 'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } } } },
      },
    },
    scopes: { audit: { write: ['reports/**'] }, inspect: { write: ['notes/**'] } },
  },
} }
`,
}

describe('a parallel step run by bernard run', { timeout: 120_000 }, () => {
  it('takes one checkpoint for its two scoped lanes, and tells the lanes of each graph to whoever follows the run', async ({
    onTestFinished,
  }) => {
    const project = cliProject(CONFIG, onTestFinished)
    project.claude.answerTickets({ id: '01', graph: 'ticket' })

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])

    expect(status, output).toBe(0)
    expect(project.claude.started('audit', '01')).toBe(1)
    expect(project.claude.started('inspect', '01')).toBe(1)
    const checkpoints = traceOf(project.cwd).filter(
      (event) => event.type === 'work.start' && event.kind === 'checkpoint' && event.ticket === '01',
    )
    expect(checkpoints).toHaveLength(1)

    const runs = join(project.cwd, 'tmp/factory/runs')
    const [run = ''] = readdirSync(runs)
    const machines = JSON.parse(readFileSync(join(runs, run, 'machines.json'), 'utf8'))
    expect(machines.tickets.ticket.lanes).toEqual({ checks: ['audit', 'inspect'] })
    expect(machines.tickets.plain).not.toHaveProperty('lanes')
  })
})
