import { describe, expect, it } from 'vitest'
import { cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { recordFile } from '#cli-test/helpers/records/records-on-remote.ts'
import { stepEnds } from '#cli-test/helpers/records/trace.ts'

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
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } }, delivery: { graphs: { ticket: { start: 'build', steps: { build: { command: 'sleep 2.5', onPass: 'ticket-report' }, 'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } } } } } },
  },
} }
`,
}

describe.runIf(process.platform === 'linux')('the machine usage bernard run records', { timeout: 180_000 }, () => {
  it('holds the same machine usage in an attempt’s record line as on its step.end', async ({ onTestFinished }) => {
    const project = cliProject(CONFIG, onTestFinished)

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])

    expect(status, output).toBe(0)
    const result = (recordFile(project.cwd, 'docs/features/invoices/.pipeline/01/log.jsonl') ?? '')
      .split('\n')
      .map((line) => JSON.parse(line))
      .find((line) => line.kind === 'result' && line.step === 'build')
    const [end] = stepEnds(project.cwd, 'build')
    expect(result?.usage).toEqual(end?.usage)
    expect(end?.usage).toMatchObject({
      cpuMs: expect.any(Number),
      peakMemoryBytes: expect.any(Number),
      machine: { runner: 'local', platform: 'linux', method: 'pss-smaps' },
    })
  })
})
