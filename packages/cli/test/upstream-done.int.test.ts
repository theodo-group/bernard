import { describe, expect, it } from 'vitest'
import { cliProject } from './helpers/cli-project.ts'

const config = (upstream: string) => ({
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' } },
  defaultPipeline: 'main',
}
`,
  pipelines: `export default { pipelines: {
  main: {
    upstream: ${upstream},
    downstream: { start: 'wrap-up', steps: { 'wrap-up': { skill: 'report', onPass: 'DONE' } } }, delivery: { graphs: { ticket: { start: 'build', steps: { build: { onPass: 'report' }, report: { onPass: 'DONE' } } } } },
  },
} }
`,
})

const INTERACTIVE = config(
  `{ start: 'plan', steps: { plan: { interactive: true, onPass: 'tickets' }, tickets: { onPass: 'DELIVER' } } }`,
)

const REVIEWED_INTERACTIVE = config(
  `{ start: 'plan', steps: { plan: { interactive: true, onPass: 'plan-review' }, 'plan-review': { gate: true, onPass: 'tickets', onChanges: 'plan' }, tickets: { onPass: 'DELIVER' } } }`,
)

describe.concurrent('--upstream-done', { timeout: 120_000 }, () => {
  it('waits at an interactive upstream step without it', async ({ onTestFinished }) => {
    const project = cliProject(INTERACTIVE, onTestFinished)

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])

    expect(status, output).toBe(1)
    expect(output).toContain('upstream  waiting on a human at plan')
  })

  it('completes the interactive upstream step a human ran, and goes on to deliver', async ({ onTestFinished }) => {
    const project = cliProject(INTERACTIVE, onTestFinished)

    const { status, output } = await project.bernard(['run', 'invoices', '--upstream-done', '--foreground'])

    expect(status, output).toBe(0)
    expect(output).toContain('plan: done by a human beforehand')
    expect(output).toContain('feature delivered')
  })

  it('completes the interactive step and stops at the gate that reviews it', async ({ onTestFinished }) => {
    const project = cliProject(REVIEWED_INTERACTIVE, onTestFinished)

    const { status, output } = await project.bernard(['run', 'invoices', '--upstream-done', '--foreground'])

    expect(status, output).toBe(1)
    expect(output).toContain('plan: done by a human beforehand')
    expect(output).toContain('upstream  waiting on a human at plan-review')
  })
})
