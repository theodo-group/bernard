import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, type TestContext } from 'vitest'
import { type CliProject, cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { commitRecordsOnRemote } from '#cli-test/helpers/records/records-on-remote.ts'
import { viewerOn } from '#cli-test/helpers/runs/viewer-actions.ts'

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
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } }, delivery: { graphs: { ticket: { start: 'implement', steps: { implement: { prompt: 'implement', onPass: 'ticket-report' }, 'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } } } } } },
  },
} }
`,
}

const AT = '2026-12-01T10:00:00.000Z'

const graph = (start: string, steps: Record<string, object>) => ({ start, steps, maxFailures: 2 })

// The pipeline as the version before prompts recorded it: its agent steps name no prompt, and run the skill named
// after them or the one they give.
const SKILL_PIPELINE = {
  upstream: graph('plan', {
    plan: { onPass: 'tickets', onExhausted: 'BLOCK' },
    tickets: { onPass: 'DELIVER', onExhausted: 'BLOCK' },
  }),
  downstream: graph('wrap-up', { 'wrap-up': { skill: 'report', onPass: 'DONE', onExhausted: 'BLOCK' } }),
  delivery: {
    pullRequests: 'per-feature',
    segments: {},
    graphs: {
      ticket: graph('implement', {
        implement: { onPass: 'report', onExhausted: 'BLOCK' },
        report: { onPass: 'DONE', onExhausted: 'BLOCK' },
      }),
    },
  },
  baseBranch: 'main',
  openQuestions: 'decide-and-log',
  maxCrashes: 2,
  maxSilence: '15m',
  commandTimeout: '10m',
}

const passed = (step: string, outcome: object = {}) => ({
  at: AT,
  kind: 'result',
  step,
  attempt: 1,
  outcome: { result: 'passed', openQuestions: [], ...outcome },
})

const log = (lines: object[]) => lines.map((line) => `${JSON.stringify(line)}\n`).join('')

const request = (step: string, ticket?: string) => ({
  feature: 'invoices',
  ...(ticket !== undefined && { ticket }),
  step,
  attempt: 1,
  branch: ticket === undefined ? 'feat/invoices' : `ticket/invoices-${ticket}`,
  baseBranch: 'main',
  skill: step,
  handoff: step,
})

const attempt = (step: string, ticket?: string) => {
  const where = ticket === undefined ? 'invoices' : `invoices-${ticket}`
  const at = { where, step, ...(ticket !== undefined && { ticket }), attempt: 1 }
  return [
    { type: 'step.start', ...at, attemptId: `${where}/${step}-1`, request: request(step, ticket), supervisor: 'none' },
    { type: 'step.end', ...at, request: request(step, ticket), outcome: { result: 'passed', openQuestions: [] } },
  ]
}

const TICKETS = [{ id: '01', title: 'Export the invoices', dependsOn: [] }]

function leftBySkills({ onTestFinished }: Pick<TestContext, 'onTestFinished'>): CliProject {
  const project = cliProject(CONFIG, onTestFinished)
  commitRecordsOnRemote(project.cwd, {
    files: {
      'docs/features/invoices/.pipeline/feature/log.jsonl': log([
        { at: AT, kind: 'start', name: 'main', factory: { version: '0.1.4' }, pipeline: SKILL_PIPELINE },
        passed('plan', { slug: 'invoice-export' }),
        passed('tickets', { tickets: TICKETS.map(({ id, dependsOn }) => ({ id, dependsOn })) }),
      ]),
      'docs/features/invoices/.pipeline/01/log.jsonl': log([passed('implement')]),
    },
    message: 'records of 0.1.4',
  })
  const run = join(project.cwd, 'tmp/factory/runs/20261201-100000')
  mkdirSync(run, { recursive: true })
  writeFileSync(join(run, 'run.json'), JSON.stringify({ feature: 'invoices', command: 'run', pid: 1, startedAt: AT }))
  const trace = [
    { type: 'run.pipeline', pipelineName: 'main', pipeline: SKILL_PIPELINE, harness: 'claude-code' },
    ...attempt('plan'),
    ...attempt('tickets'),
    { type: 'tickets', tickets: TICKETS },
    ...attempt('implement', '01'),
    { type: 'run.end', status: 'interrupted', waiting: ['feature', 'ticket-01'], done: [] },
  ]
  writeFileSync(join(run, 'events.jsonl'), log(trace.map((line) => ({ at: AT, ...line }))))
  return project
}

describe('a feature the previous version left unfinished, its agent steps running skills', { timeout: 120_000 }, () => {
  it('shows in the status, and exits 0', async ({ onTestFinished }) => {
    const project = leftBySkills({ onTestFinished })

    const { status, stdout, stderr } = await project.bernard(['status', 'invoices'])

    expect(status, stderr).toBe(0)
    expect(stdout).toMatch(/^invoices /)
  })

  it('is listed by the viewer from its trace', async ({ onTestFinished }) => {
    const project = leftBySkills({ onTestFinished })

    const viewer = await viewerOn(project, onTestFinished)

    expect(await viewer.statuses('invoices')).toEqual(['interrupted'])
  })

  it('refuses its resume, as its steps ran skills, and starts no session', async ({ onTestFinished }) => {
    const project = leftBySkills({ onTestFinished })

    const { status, output } = await project.bernard(['resume', 'invoices', '--foreground'])

    expect(status).toBe(1)
    expect(output).toContain(
      'feature invoices was started by Bernard 0.1.4, whose agent steps ran skills: this version starts each agent step from the prompt the config gives it, and cannot resume them: finish it on that version, or start it again from scratch with `bernard run invoices --fresh`',
    )
    expect(project.claude.sessions()).toEqual([])
  })
})

const CURRENCY = {
  id: 'currency',
  question: 'Which currency do the totals use?',
  choice: 'EUR',
  why: 'The client invoices in euros.',
  options: ['USD'],
}

const DECIDING = {
  ...CONFIG,
  pipelines: `export default { pipelines: {
  main: {
    upstream: { start: 'plan', steps: { plan: { prompt: 'plan', onPass: 'tickets' }, tickets: { prompt: 'tickets', onPass: 'DELIVER' } } },
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } },
    delivery: { graphs: { ticket: { start: 'build', steps: { build: { prompt: 'build', onPass: 'ticket-report' }, 'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } } } } } },
  },
} }
`,
}

async function waitingOnPlan({ onTestFinished }: Pick<TestContext, 'onTestFinished'>): Promise<CliProject> {
  const project = cliProject(DECIDING, onTestFinished)
  project.claude.decide('plan', [CURRENCY])
  const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])
  expect(status, output).toBe(1)
  expect(output).toContain('upstream  waiting on the decisions of plan')
  expect(output).toContain('currency: Which currency do the totals use? Chosen: EUR (or USD)')
  return project
}

describe('a feature whose step waits on its decisions', { timeout: 120_000 }, () => {
  it('keeps every choice on a resume with no answer, and goes on without running the step again', async ({
    onTestFinished,
  }) => {
    const project = await waitingOnPlan({ onTestFinished })

    const { status, output } = await project.bernard(['resume', 'invoices', '--foreground', '--keep'])

    expect(status, output).toBe(0)
    expect(project.claude.started('plan')).toBe(1)
    expect(project.claude.started('tickets')).toBe(1)
    expect(project.claude.request('build', '01')).toContain('"choice": "EUR"')
  })

  it('changes the decision an answer names, and runs the step again with the answers', async ({ onTestFinished }) => {
    const project = await waitingOnPlan({ onTestFinished })

    const { status, output } = await project.bernard(['resume', 'invoices', '--foreground', '--answer', 'currency=USD'])

    expect(status, output).toBe(0)
    expect(project.claude.started('plan')).toBe(2)
    expect(project.claude.request('plan')).toMatch(/"answers": \{\s*"currency": "USD"\s*\}/)
    expect(project.claude.request('build', '01')).toContain('"answer": "USD"')
  })

  it('refuses an answer to a decision the step did not take, and runs nothing', async ({ onTestFinished }) => {
    const project = await waitingOnPlan({ onTestFinished })

    const { status, output } = await project.bernard([
      'resume',
      'invoices',
      '--foreground',
      '--answer',
      'currency=USD',
      '--answer',
      'vat=yes',
    ])

    expect(status).toBe(1)
    expect(output).toContain('upstream has no decision vat')
    expect(project.claude.started('plan')).toBe(1)
  })
})
