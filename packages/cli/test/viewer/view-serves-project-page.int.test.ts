import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { describe, expect, it, type TestContext } from 'vitest'
import { view } from '#cli/viewer/view.ts'
import { type CliProject, cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { branchRecordReads, branchRecords } from '#cli-test/helpers/records/branch-records.ts'
import { createJsonlTelemetry } from '#cli-test/helpers/records/telemetry.ts'
import { checkoutHost, killRunServer } from '#cli-test/helpers/runs/run-sessions.ts'
import { createWorkspaceSlots } from '#cli-test/helpers/runs/workspace-slots.ts'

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
    scopes: { build: { write: ['src/**'] } },
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } }, delivery: { graphs: { ticket: { start: 'build', maxFailures: 0, steps: { build: { prompt: 'build', onPass: 'review' }, review: { gate: true, onPass: 'report' }, report: { prompt: 'report', onPass: 'DONE' } } } } },
  },
} }
`,
}

async function serve(
  project: CliProject,
  { onTestFinished, ...options }: Pick<TestContext, 'onTestFinished'> & Partial<Parameters<typeof view>[0]>,
) {
  const built = join(project.root, 'built')
  for (const dir of ['viewer', 'docs']) {
    mkdirSync(join(built, dir), { recursive: true })
    writeFileSync(join(built, dir, 'index.html'), '<html></html>')
  }
  const free = createServer()
  await new Promise<void>((resolve) => free.listen(0, '127.0.0.1', resolve))
  const address = free.address()
  const port = typeof address === 'object' && address !== null ? address.port : 0
  await new Promise((resolve) => free.close(resolve))

  const served = await view({
    cwd: project.cwd,
    port,
    dist: join(built, 'viewer'),
    viewerBuild: { from: 'package' },
    docs: join(built, 'docs'),
    env: { PATH: project.env.PATH, HOME: project.env.HOME },
    adapterEnvs: [],
    createRunner: () => {
      throw new Error('the viewer starts no runner of its own')
    },
    createRecords: branchRecords,
    createRecordReads: branchRecordReads,
    createTelemetry: createJsonlTelemetry,
    createTracker: async () => undefined,
    findStranded: async () => [],
    createWorkspaceSlots,
    checkRunner: async () => {},
    mirrorRuns: () => undefined,
    findRunArchive: () => undefined,
    createRunHost: async (_, options) => checkoutHost(project.cwd, { bernard: options.bernard, env: options.env }),
    prompt: undefined,
    log: () => {},
    warn: () => {},
    bernard: ['unused'],
    isRefusal: (error): error is Error => error instanceof Error,
    ...options,
  })
  onTestFinished(served.close)
  return served
}

describe('bernard view serving the project page from the records branch', () => {
  it('answers the features the records hold, and the config, on /api/project', async (context) => {
    const project = cliProject(CONFIG, context.onTestFinished)
    project.claude.answerTickets({ id: '01' })
    project.claude.write('build', { path: '.github/workflows/x.yml', content: 'name: ci\n' })
    project.claude.write('build', { path: 'src/app.ts', content: 'export {}\n' })
    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])
    expect(status, output).toBe(1)
    context.onTestFinished(() => killRunServer(project.cwd))
    const served = await serve(project, { onTestFinished: context.onTestFinished })

    const response = await fetch(`${served.url}/api/project?reading=one&state=blocked`)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      config: { defaultPipeline: 'main', adapters: { forge: { type: 'github' }, records: { type: 'branch' } } },
      features: [{ feature: 'invoices', state: 'blocked', ticketsDone: 0, ticketsTotal: 1 }],
      totals: { features: 1 },
      skipped: [],
    })
    const none = await fetch(`${served.url}/api/project?reading=one&state=done`)
    expect(await none.json()).toMatchObject({ features: [], totals: { features: 0 } })
  })

  it("answers the git name of the person who serves it as the viewer's user on /api/factory", async (context) => {
    const project = cliProject(CONFIG, context.onTestFinished)
    execFileSync('git', ['config', 'user.name', 'Alice'], { cwd: project.cwd })
    const served = await serve(project, { onTestFinished: context.onTestFinished })

    expect(await (await fetch(`${served.url}/api/factory`)).json()).toMatchObject({ user: 'Alice' })
  })

  it("logs in to the team's harness and shows it, over a local copilot, when the runs go on in workspaces", async (context) => {
    const onCoder = CONFIG.config.replace("{ type: 'local' }", "{ type: 'coder', template: 'acme', repo: 'acme/app' }")
    const project = cliProject({ ...CONFIG, config: onCoder }, context.onTestFinished)
    writeFileSync(join(project.cwd, '.factory/factory.local.ts'), `export default { harness: 'copilot' }\n`)
    const said: string[] = []

    const served = await serve(project, {
      onTestFinished: context.onTestFinished,
      env: { ...project.env, GH_TOKEN: 'token' },
      prompt: async () => '',
      log: (line) => said.push(line),
    })

    expect(said).toContain('Claude Code sessions use CLAUDE_CODE_OAUTH_TOKEN')
    const page = await (await fetch(`${served.url}/api/project?reading=one`)).json()
    const harnesses = page.config.steps.flatMap((step: { harness?: string }) => step.harness ?? [])
    expect(new Set(harnesses)).toEqual(new Set(['claude-code']))
  })
})
