import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FeatureName, TicketId } from '@bernard/contracts/ids'
import type { Actions } from '@bernard/viewer/shared/actions'
import { describe, expect, it, type TestContext } from 'vitest'
import { loadConfig } from '#cli/config.ts'
import { viewerActions } from '#cli/viewer/actions.ts'
import { type CliProject, cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { branchRecordReads, branchRecords } from '#cli-test/helpers/records/branch-records.ts'
import { createJsonlTelemetry } from '#cli-test/helpers/records/telemetry.ts'
import { checkoutHost, killRunServer } from '#cli-test/helpers/runs/run-sessions.ts'
import { createWorkspaceSlots } from '#cli-test/helpers/runs/workspace-slots.ts'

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
    delivery: { graphs: { ticket: { start: 'build', steps: { build: { prompt: 'build', onPass: 'review' }, review: { gate: true, onPass: 'report' }, report: { prompt: 'report', onPass: 'DONE' } } } } },
  },
} }
`,
}

const INBOX = 'tmp/factory/inbox/invoices'
const STARTED = 'run-session-started'
const invoices = FeatureName.parse('invoices')

const inboxFiles = (project: CliProject) =>
  existsSync(join(project.cwd, INBOX))
    ? readdirSync(join(project.cwd, INBOX)).filter((name) => name.endsWith('.json'))
    : []

/** Ticket 01 waits at its gate while build 02 runs: the process that drives the feature is paused, so that no tick takes an answer. */
async function waitingWhileDriven(context: TestContext): Promise<CliProject> {
  const project = cliProject(GATED, context.onTestFinished)
  project.claude.answerTickets({ id: '01' }, { id: '02' })
  project.claude.hang('build', '02')
  const run = project.start(['run', 'invoices', '--foreground'])
  await run.reached(
    async () =>
      project.claude.started('build', '02') === 1 &&
      (await project.bernard(['status', 'invoices'])).stdout.includes('ticket 01  waiting on a human at review'),
    { what: 'ticket 01 at its gate while build 02 runs', signals: project.signals },
  )
  run.child.kill('SIGSTOP')
  context.onTestFinished(() => void run.child.kill('SIGCONT'))
  return project
}

async function viewerOn(
  project: CliProject,
  context: TestContext,
): Promise<{ actions: Actions; checks: () => number }> {
  context.onTestFinished(() => killRunServer(project.cwd))
  let checks = 0
  const bernard = join(project.root, 'bernard.sh')
  writeFileSync(bernard, `#!/bin/sh\ntouch ${join(project.root, STARTED)}\nexit 0\n`, { mode: 0o755 })
  const actions = viewerActions(await loadConfig(join(project.cwd, '.factory')), {
    cwd: project.cwd,
    env: project.env,
    adapterEnvs: [],
    createRunner: () => {
      throw new Error('the viewer starts no runner of its own')
    },
    createRecords: branchRecords,
    createTelemetry: createJsonlTelemetry,
    createRecordReads: branchRecordReads,
    createTracker: async () => undefined,
    findStranded: async () => [],
    createWorkspaceSlots,
    closing: new AbortController().signal,
    checkRunner: async () => {
      checks += 1
    },
    createRunHost: async (_, options) => checkoutHost(project.cwd, { bernard: options.bernard, env: options.env }),
    log: () => {},
    warn: () => {},
    bernard: [bernard],
    user: 'Alice',
    isRefusal: (error): error is Error => error instanceof Error,
  })
  return { actions, checks: () => checks }
}

describe('the viewer answering a gate of a feature a process of this checkout drives', () => {
  it('writes the answer to the inbox, naming its ticket and gate step, and starts no run session', async (context) => {
    const project = await waitingWhileDriven(context)
    const { actions, checks } = await viewerOn(project, context)

    const answered = await actions.resume({
      launch: 'l1',
      feature: invoices,
      ticket: TicketId.parse('01'),
      event: { type: 'gate.approved' },
    })

    expect(answered).toEqual({ answered: 'invoices' })
    const written = inboxFiles(project).map((file) => JSON.parse(readFileSync(join(project.cwd, INBOX, file), 'utf8')))
    expect(written).toEqual([{ feature: 'invoices', ticket: '01', step: 'review', event: { type: 'gate.approved' } }])
    expect(checks()).toBe(0)
    expect(existsSync(join(project.root, STARTED))).toBe(false)
    expect(actions.launches([])).toEqual([])
  })

  it("returns the inbox's refusal as the action's error, writing nothing and starting no run session", async (context) => {
    const project = await waitingWhileDriven(context)
    const { actions, checks } = await viewerOn(project, context)

    const refused = await actions.resume({
      launch: 'l1',
      feature: invoices,
      ticket: TicketId.parse('02'),
      event: { type: 'gate.approved' },
    })

    expect(refused).toEqual({
      refused: expect.stringMatching(
        /^ticket 02 waits on no human: build #1 in progress\. Waiting on a human:\n +ticket 01 {2}waiting on a human at review\n/,
      ),
      why: 'refused',
    })
    expect(inboxFiles(project)).toEqual([])
    expect(checks()).toBe(0)
    expect(existsSync(join(project.root, STARTED))).toBe(false)
    expect(actions.launches([])).toEqual([])
  })

  it('refuses an answer the inbox does not take while a process drives the feature, starting no run session', async (context) => {
    const project = await waitingWhileDriven(context)
    const { actions } = await viewerOn(project, context)

    const refused = await actions.resume({
      launch: 'l1',
      feature: invoices,
      ticket: TicketId.parse('01'),
      event: { type: 'decisions.confirmed' },
    })

    expect(refused).toEqual({ refused: expect.stringContaining('invoices'), why: 'driven' })
    expect(inboxFiles(project)).toEqual([])
    expect(existsSync(join(project.root, STARTED))).toBe(false)
  })
})
