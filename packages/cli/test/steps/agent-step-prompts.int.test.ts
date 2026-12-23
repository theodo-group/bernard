import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, type TestContext } from 'vitest'
import { type CliProject, cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { recordFile } from '#cli-test/helpers/records/records-on-remote.ts'
import { traceOf } from '#cli-test/helpers/records/trace.ts'

const CONFIG = `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' } },
  defaultPipeline: 'main',
}
`

const pipelines = (target: string) => `import { definePrompt, z } from '@theodo/bernard/config'
import { codeReview, coreReviewers } from '@theodo/bernard/prompts'

const build = definePrompt(z.strictObject({ target: z.string() }), ({ target }, { project }) => \`Build the invoices of \${project.name} for \${target}.\`)

export default { pipelines: {
  main: {
    upstream: { start: 'plan', steps: { plan: { prompt: 'Plan the invoices.', onPass: 'tickets' }, tickets: { prompt: 'Cut the tickets.', onPass: 'DELIVER' } } },
    downstream: { start: 'report', steps: { report: { prompt: 'Report the feature.', onPass: 'DONE' } } },
    delivery: { graphs: { ticket: { start: 'build', steps: {
      build: { prompt: build({ target: '${target}' }), onPass: 'review' },
      review: { prompt: codeReview(), subagents: coreReviewers, onPass: 'report' },
      report: { prompt: 'Report the ticket.', onPass: 'DONE' },
    } } } },
  },
} }
`

const PROMPT_TEXTS = [
  'Plan the invoices.',
  'Cut the tickets.',
  'Build the invoices of Acme',
  'Report the',
  'code review',
]

function invoices({ onTestFinished }: Pick<TestContext, 'onTestFinished'>): CliProject {
  const project = cliProject({ config: CONFIG, pipelines: pipelines('the web') }, onTestFinished)
  project.claude.answerTickets({ id: '01' })
  return project
}

const recorded = (project: CliProject, actor: string) =>
  (recordFile(project.cwd, `docs/features/invoices/.pipeline/${actor}/log.jsonl`) ?? '').split('\n')

describe('the prompt of an agent step', { timeout: 120_000 }, () => {
  it('is recorded and traced by its params, or as free text, and never by its text', async ({ onTestFinished }) => {
    const project = invoices({ onTestFinished })

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])

    expect(status, output).toBe(0)
    const [start = ''] = recorded(project, 'feature')
    const { steps } = JSON.parse(start).pipeline.delivery.graphs.ticket
    expect(steps.build.prompt).toEqual({ params: { target: 'the web' } })
    expect(steps.review).toMatchObject({
      prompt: { params: {} },
      subagents: ['review-quality', 'review-security-bugs', 'review-tests'],
    })
    expect(steps.report.prompt).toEqual({ freeText: true })
    const requests = Object.fromEntries(
      traceOf(project.cwd).flatMap((event) =>
        event.type === 'step.start' ? [[event.step, 'request' in event ? event.request : undefined]] : [],
      ),
    )
    expect(requests).toMatchObject({
      plan: { prompt: { freeText: true }, subagents: [] },
      build: { prompt: { params: { target: 'the web' } }, subagents: [] },
      review: { prompt: { params: {} }, subagents: ['review-quality', 'review-security-bugs', 'review-tests'] },
    })
    const written = [
      ...recorded(project, 'feature'),
      ...recorded(project, '01'),
      ...traceOf(project.cwd).map((event) => JSON.stringify(event)),
    ].join('\n')
    for (const text of PROMPT_TEXTS) {
      expect(written).not.toContain(text)
    }
    expect(project.claude.prompt('plan')).toBe('Plan the invoices.')
    expect(project.claude.prompt('build', '01')).toBe('Build the invoices of Acme for the web.')
  })

  it('starts a step with subagents with the session given those agents, and the others with none', async ({
    onTestFinished,
  }) => {
    const project = invoices({ onTestFinished })

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])

    expect(status, output).toBe(0)
    const agents = project.claude.agents('review', '01') ?? {}
    expect(Object.keys(agents)).toEqual(['review-quality', 'review-security-bugs', 'review-tests'])
    expect(agents['review-tests']).toMatchObject({ description: expect.any(String), prompt: expect.any(String) })
    expect(project.claude.prompt('review', '01')).toContain('code review')
    expect(project.claude.agents('build', '01')).toBeUndefined()
  })

  it('refuses a resume once the config changed its params, and starts no session', async ({ onTestFinished }) => {
    const project = invoices({ onTestFinished })
    project.claude.block('build')
    const blocked = await project.bernard(['run', 'invoices', '--foreground'])
    expect(blocked.status, blocked.output).toBe(1)
    writeFileSync(join(project.cwd, '.factory/pipelines.ts'), pipelines('mobile'))
    project.claude.unblock('build')

    const { status, output } = await project.bernard(['resume', 'invoices', '--foreground'])

    expect(status).toBe(1)
    expect(output).toContain(
      `feature invoices cannot resume: its sessions start from the prompts of the config, which no longer gives the steps of its pipeline "main" as they were recorded. A resume checks that each recorded agent step is still an agent step, with the same params and the same subagents; a prompt's text is not recorded, so an edit to a prompt's source, or a swap for another prompt with equal params, goes unseen:`,
    )
    expect(output).toContain(
      `- the prompt of step "build" of the graph "ticket" of the pipeline "main" was recorded with {"params":{"target":"the web"}}, and the config now gives it {"params":{"target":"mobile"}}`,
    )
    expect(output).toContain('bernard run invoices --fresh')
    expect(project.claude.started('build', '01')).toBe(1)
  })
})
