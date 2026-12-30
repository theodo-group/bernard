import { describe, expect, it } from 'vitest'
import { cliProject } from '#cli-test/helpers/projects/cli-project.ts'

const CONFIG = {
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local', maxWorkspaces: 2 } },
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

const TICKETS = ['01', '02', '03']

describe('the status of a ticket queued for a workspace slot', () => {
  it('prints the ticket queued at its place, apart from the running ones, then in progress once it takes a slot', async ({
    onTestFinished,
  }) => {
    const project = cliProject(CONFIG, onTestFinished)
    project.claude.answerTickets(...TICKETS.map((id) => ({ id })))
    for (const ticket of TICKETS) {
      project.claude.hang('build', ticket)
    }
    const status = async () => (await project.bernard(['status', 'invoices'])).stdout
    const run = project.start(['run', 'invoices', '--foreground'])

    const queuedIn = (shown: string) =>
      TICKETS.filter((ticket) => shown.includes(`ticket ${ticket}  build queued for a workspace slot`))
    const runningIn = (shown: string) =>
      TICKETS.filter((ticket) => new RegExp(`ticket ${ticket} {2}build #\\d+ in progress`).test(shown))
    let queuedAt = ''
    await run.reached(
      async () => {
        queuedAt = await status()
        return queuedIn(queuedAt).length === 2 && runningIn(queuedAt).length === 1
      },
      { what: 'one ticket running and two queued for a workspace slot', signals: project.signals },
    )
    const queued = queuedIn(queuedAt)
    const running = runningIn(queuedAt)
    expect(running, queuedAt).toHaveLength(1)
    expect(queued, queuedAt).toHaveLength(2)
    const placeOf = (ticket: string) =>
      new RegExp(`ticket ${ticket} {2}build queued for a workspace slot, place (\\d+)\n`).exec(queuedAt)?.[1]
    expect(queued.map(placeOf).sort(), queuedAt).toEqual(['1', '2'])
    expect(queuedAt).not.toMatch(/left by a stopped run/)

    for (const ticket of running) {
      project.claude.release('build', ticket)
    }
    const first = queued.find((ticket) =>
      queuedAt.includes(`ticket ${ticket}  build queued for a workspace slot, place 1`),
    )
    await run.reached(async () => new RegExp(`ticket ${first} {2}build #\\d+ in progress`).test(await status()), {
      what: `ticket ${first} in progress`,
      signals: project.signals,
    })
    for (const ticket of queued) {
      project.claude.release('build', ticket)
    }
    expect((await run.closed).code, run.output()).toBe(1)
  })
})
