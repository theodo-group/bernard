import { describe, expect, it, type TestContext } from 'vitest'
import { type CliProject, cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { recordFile } from '#cli-test/helpers/records/records-on-remote.ts'
import type { Finished } from '#cli-test/helpers/runs/bernard-cli.ts'

const config = ({ upstream, graph }: { upstream: string; graph: string }) => ({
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
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } }, delivery: { graphs: { ticket: ${graph} } },
  },
} }
`,
})

const DOCUMENT_GATE = config({
  upstream: `{ start: 'plan', steps: { plan: { prompt: 'plan', onPass: 'plan-review' }, 'plan-review': { gate: true, onPass: 'tickets', onChanges: 'plan' }, tickets: { prompt: 'tickets', onPass: 'DELIVER' } } }`,
  graph: `{ start: 'build', steps: { build: { prompt: 'build', onPass: 'ticket-report' }, 'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } } } }`,
})

const TICKET_GATE = config({
  upstream: `{ start: 'plan', steps: { plan: { prompt: 'plan', onPass: 'tickets' }, tickets: { prompt: 'tickets', onPass: 'DELIVER' } } }`,
  graph: `{ start: 'build', steps: { build: { prompt: 'build', onPass: 'review' }, review: { gate: true, onPass: 'ticket-report' }, 'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } } } }`,
})

const FEATURE_RECORD = 'docs/features/invoices/.pipeline/feature/log.jsonl'

// biome-ignore lint/style/noProcessEnv: `pnpm demo:merged` sets BERNARD_DEMO to print what a human types and reads
const demo = process.env.BERNARD_DEMO !== undefined

function invoices({ onTestFinished }: TestContext, overlay: ReturnType<typeof config>): CliProject {
  const project = cliProject(overlay, onTestFinished)
  const shown = async (args: string[]): Promise<Finished> => {
    const result = await project.bernard(args)
    process.stdout.write(`$ bernard ${args.join(' ')}\n${result.stdout}${result.stderr}\n`)
    return result
  }
  return demo ? { ...project, bernard: shown } : project
}

describe('bernard resume --merged', { timeout: 120_000 }, () => {
  it("passes a document's pull-request gate on a merge, and records it", async (context) => {
    const project = invoices(context, DOCUMENT_GATE)

    const stalled = await project.bernard(['run', 'invoices', '--foreground'])
    expect(stalled.status, stalled.output).toBe(1)
    expect(stalled.output).toContain('upstream  waiting on a human at plan-review')
    expect(stalled.output).toMatch(/bernard resume invoices -C \S+ --merged\n/)

    const merged = await project.bernard(['resume', 'invoices', '--merged', '--foreground'])
    expect(merged.status, merged.output).toBe(0)
    expect(merged.output).toContain('feature delivered')
    expect(recordFile(project.cwd, FEATURE_RECORD)).toContain('"type":"pr.merged"')
  })

  it('passes a ticket’s gate on a merge, so that a ticket that depends on two such tickets starts', async (context) => {
    const project = invoices(context, TICKET_GATE)
    project.claude.answerTickets({ id: '01' }, { id: '02' }, { id: '03', dependsOn: ['01', '02'] })
    expect((await project.bernard(['run', 'invoices', '--foreground'])).status).toBe(1)

    await project.bernard(['resume', 'invoices', '-t', '01', '--merged', '--foreground'])
    const { status, output } = await project.bernard(['resume', 'invoices', '-t', '02', '--merged', '--foreground'])

    expect(status, output).toBe(1)
    expect(output).toContain('ticket 03  waiting on a human at review')
    expect(project.claude.started('build', '03')).toBe(1)
  })
})
