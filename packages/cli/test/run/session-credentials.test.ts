import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it } from 'vitest'
import type { RunHost } from '#cli/runners/run-host.ts'
import { preflight } from '#cli/session/preflight.ts'

function project() {
  const cwd = tempFolder('factory-run-host-')
  mkdirSync(join(cwd, '.factory'))
  writeFileSync(
    join(cwd, '.factory/factory.config.ts'),
    `export default { harness: 'claude-code', project: { name: 'Acme' }, adapters: { forge: { type: 'github' }, runner: { type: 'coder', template: 'acme', repo: 'acme/app' } }, defaultPipeline: 'main' }\n`,
  )
  writeFileSync(
    join(cwd, '.factory/pipelines.ts'),
    `export default { pipelines: { main: { upstream: { start: 'plan', steps: { plan: { prompt: 'Do the step.', onPass: 'tickets' }, tickets: { prompt: 'Do the step.', onPass: 'DELIVER' } } }, downstream: { start: 'wrap-up', steps: { 'wrap-up': { segment: 'ready-for-review', exits: { ready: 'DONE' } } } }, delivery: { graphs: { ticket: { start: 'implement', steps: { implement: { prompt: 'Do the step.', onPass: 'report' }, report: { prompt: 'Do the step.', onPass: 'DONE' } } } } } } } }\n`,
  )
  return cwd
}

const reached = () => {
  throw new Error('the workspace was reached')
}

const workspace: RunHost = {
  where: 'workspace invoices-plan',
  startRun: reached,
  attach: reached,
  driver: reached,
  stop: reached,
}

const unopened = () => {
  throw new Error('the runner opened')
}

function launch(cwd: string, log: (line: string) => void = () => undefined) {
  return preflight({
    cwd,
    feature: FeatureName.parse('invoices'),
    command: 'run',
    env: { HOME: cwd, CLAUDE_CODE_OAUTH_TOKEN: 'the login', GH_TOKEN: 'the GitHub token' },
    adapterEnvs: [],
    createRunner: unopened,
    createRecords: unopened,
    createTelemetry: unopened,
    createRecordReads: unopened,
    findStranded: unopened,
    createTracker: async () => undefined,
    checkRunner: async () => undefined,
    createRunHost: async () => workspace,
    bernard: [],
    log,
    upstreamDone: false,
    checked: true,
    handoffs: false,
    yes: false,
    resumeFlags: [],
  })
}

describe('the credentials a run session gets', () => {
  it("forwards the harness's login into a feature's workspace, where a launch from the viewer forwards nothing else", async () => {
    const cwd = project()

    const checked = await launch(cwd)

    expect(checked.credentials).toEqual({ CLAUDE_CODE_OAUTH_TOKEN: 'the login' })
  })
  it("are the team harness's in a workspace, which has no local config, and the launch says so", async () => {
    const cwd = project()
    writeFileSync(join(cwd, '.factory/factory.local.ts'), `export default { harness: 'copilot' }\n`)
    const said: string[] = []

    const checked = await launch(cwd, (line) => said.push(line))

    expect(checked.credentials).toEqual({ CLAUDE_CODE_OAUTH_TOKEN: 'the login' })
    expect(said).toContain(
      "workspace invoices-plan has no local config: its sessions run on the team's harness, claude-code",
    )
  })

  it('are those of the local harness when the run session is on the machine', async () => {
    const cwd = project()
    writeFileSync(
      join(cwd, '.factory/factory.local.ts'),
      `export default { harness: 'copilot', adapters: { runner: { type: 'local' } } }\n`,
    )

    const said: string[] = []

    const checked = await launch(cwd, (line) => said.push(line))

    expect(checked.credentials).toEqual({ GH_TOKEN: 'the GitHub token' })
    expect(said).toEqual([])
  })
})
