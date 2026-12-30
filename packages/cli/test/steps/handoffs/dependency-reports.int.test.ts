import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it, type TestContext } from 'vitest'
import { git } from '#cli-test/helpers/machine/git.ts'
import { type CliProject, cliProject } from '#cli-test/helpers/projects/cli-project.ts'

const SPIKE_REPORT = { summary: 'the invoices table needs an index on its date' }
const REPORT_STEP = 'ticket-report--report'
const REPORT_DIR = `docs/features/invoices/.pipeline/01/${REPORT_STEP}-1`
const WORKTREE = 'tmp/factory/worktrees/invoices-02'

/** Where the `read` command step of each ticket copies its base branch, its `reports` and the handoff each one names. */
function readFolder({ onTestFinished }: TestContext): string {
  const folder = tempFolder('bernard-dependency-reports-')
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }))
  return folder
}

const readScript = (read: string) =>
  `node -e ${JSON.stringify(
    [
      "const fs = require('node:fs')",
      "const request = JSON.parse(fs.readFileSync(process.env.BERNARD_REQUEST, 'utf8'))",
      `fs.writeFileSync('${read}/request-' + request.ticket + '.json', JSON.stringify({ baseBranch: request.baseBranch, reports: request.reports ?? null }))`,
      `for (const report of request.reports ?? []) fs.copyFileSync(report.handoffDir + '/handoff.json', '${read}/' + request.ticket + '-read-' + report.ticket + '.json')`,
    ].join('; '),
  )}`

function overlay(read: string) {
  return {
    config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' } },
  defaultPipeline: 'main',
}
`,
    pipelines: `export default { pipelines: {
  main: {
    upstream: { start: 'tickets', steps: { tickets: { prompt: 'tickets', onPass: 'DELIVER' } } },
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } },
    delivery: {
      graphs: { ticket: { start: 'build', steps: {
        build: { prompt: 'build', onPass: 'read' },
        read: { command: ${JSON.stringify(readScript(read))}, onPass: 'ticket-report' },
        'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } },
      } } },
    },
  },
} }
`,
  }
}

/** A project whose tickets end on a report, ticket 02 depending on ticket 01. */
function reportingProject(read: string, context: TestContext): CliProject {
  const project = cliProject(overlay(read), context.onTestFinished)
  project.claude.answerTickets({ id: '01' }, { id: '02', dependsOn: ['01'] })
  project.claude.handOff('report', SPIKE_REPORT)
  return project
}

const readJson = (path: string) => JSON.parse(readFileSync(path, 'utf8'))

/** A project whose run was stopped, with its sessions, while ticket 02's first step ran, which still hangs. */
async function stoppedWhileBuildingTheDependent(read: string, context: TestContext) {
  const project = reportingProject(read, context)
  project.claude.hang('build', '02')
  const run = project.start(['run', 'invoices', '--foreground'])
  await run.reached(() => project.claude.started('build', '02') === 1, {
    what: 'the session of build 02',
    signals: project.signals,
  })
  await project.crash(run)
  return project
}

const copyIn = (project: CliProject) => join(project.cwd, WORKTREE, REPORT_DIR, 'handoff.json')

describe.concurrent('the reports a ticket’s step reads', () => {
  it('are the handoffs of the report steps of the tickets it depends on, placed in its working copy', async (context) => {
    const read = readFolder(context)
    const project = reportingProject(read, context)

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])

    expect(status, output).toBe(0)
    expect(readJson(join(read, 'request-01.json'))).toEqual({ baseBranch: 'feat/invoices', reports: null })
    expect(readJson(join(read, 'request-02.json'))).toEqual({
      baseBranch: 'feat/invoices',
      reports: [{ ticket: '01', step: REPORT_STEP, handoffDir: REPORT_DIR }],
    })
    expect(readJson(join(read, '02-read-01.json'))).toEqual(SPIKE_REPORT)
  })

  it('are copied again into the ticket’s working copy by `bernard resume`', async (context) => {
    const read = readFolder(context)
    const project = await stoppedWhileBuildingTheDependent(read, context)
    rmSync(copyIn(project))

    const resumed = project.start(['resume', 'invoices', '--foreground'])
    await resumed.reached(() => existsSync(copyIn(project)), {
      what: 'the copy of the report of 01',
      signals: project.signals,
    })

    expect(readJson(copyIn(project))).toEqual(SPIKE_REPORT)
    await project.crash(resumed)
  })

  it('block the ticket, with no step started, when the records hold the report attempt but not its handoff', async (context) => {
    const read = readFolder(context)
    const project = await stoppedWhileBuildingTheDependent(read, context)
    const clone = join(project.cwd, 'tmp/factory/records/invoices')
    rmSync(join(clone, REPORT_DIR, 'handoff.json'))
    git(clone, 'add', '-A')
    git(clone, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', 'lose the report')
    git(clone, 'push', '-q', 'origin', 'HEAD:refs/heads/bernard/records')
    rmSync(copyIn(project))
    project.claude.release('build', '02')

    const { status, output } = await project.bernard(['resume', 'invoices', '--foreground'])

    const error = `ticket 02 of invoices cannot start: the handoff of ${REPORT_STEP} attempt #1 of ticket 01 is not in the records (looked for ${REPORT_DIR}/handoff.json)`
    expect(status, output).toBe(1)
    expect(output).toContain(`ticket 02  build waiting for a retry: ${error}`)
    expect(project.claude.started('build', '02')).toBe(1)
    expect(existsSync(copyIn(project))).toBe(false)
    expect(existsSync(join(read, '02-read-01.json'))).toBe(false)
  })
})
