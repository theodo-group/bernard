import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parseTraceLine } from '@bernard/contracts/record/trace'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { describe, expect, it } from 'vitest'
import { killListed } from '#cli-test/helpers/machine/processes.ts'
import { cliProject } from '#cli-test/helpers/projects/cli-project.ts'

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
    commandTimeout: '1h',
    upstream: { start: 'plan', steps: { plan: { prompt: 'plan', onPass: 'tickets' }, tickets: { prompt: 'tickets', onPass: 'DELIVER' } } },
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } }, delivery: { graphs: { ticket: { start: 'build', steps: { build: { command: 'echo $$ > build.pid; exec sleep 3600', onPass: 'ticket-report' }, 'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } } } } } },
  },
} }
`,
}

async function endOf(cwd: string) {
  const telemetry = jsonlTelemetry(join(cwd, 'tmp/factory/runs'))
  const [run] = await telemetry.runs()
  const trace = (await telemetry.read(run?.run ?? '', { kind: 'trace' })) ?? []
  return trace.flatMap((line) => parseTraceLine(line) ?? []).findLast((event) => event.type === 'run.end')
}

describe('a run writes how it ended', () => {
  it('as interrupted, when a signal stops it', async ({ onTestFailed, onTestFinished }) => {
    const project = cliProject(CONFIG, onTestFinished)
    const pidFile = join(project.cwd, 'tmp/factory/worktrees/invoices-01/build.pid')
    onTestFailed(() => killListed(pidFile))
    const run = project.start(['run', 'invoices', '--foreground'])
    await run.reached(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8').trim() !== '', {
      what: 'the build command',
      signals: [...project.signals, dirname(pidFile)],
    })

    run.child.kill('SIGTERM')
    await run.closed

    expect(await endOf(project.cwd)).toMatchObject({ status: 'interrupted' })
  })

  it('as failed, with its error, when it stops on one', async ({ onTestFinished }) => {
    const project = cliProject(CONFIG, onTestFinished)

    const { code } = await project.start(['resume', 'invoices', '--foreground']).closed

    expect(code).not.toBe(0)
    expect(await endOf(project.cwd)).toMatchObject({ status: 'failed', error: expect.any(String) })
  })
})
