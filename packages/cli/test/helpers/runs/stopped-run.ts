import type { SupervisorKind } from '@bernard/contracts/config'
import type { TestContext } from 'vitest'
import { type CliProject, cliProject } from '#cli-test/helpers/projects/cli-project.ts'

export const gated = (supervisor: SupervisorKind, setupLog?: string) => ({
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local', supervisor: '${supervisor}'${setupLog === undefined ? '' : `, worktree: { setup: ${JSON.stringify(`pwd -P >> '${setupLog}'`)} }`} } },
  defaultPipeline: 'main',
}
`,
  pipelines: `export default { pipelines: {
  main: {
    upstream: { start: 'plan', steps: { plan: { prompt: 'plan', onPass: 'tickets' }, tickets: { prompt: 'tickets', onPass: 'DELIVER' } } },
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } }, delivery: { graphs: { ticket: { start: 'build', steps: { build: { prompt: 'build', onPass: 'review' }, review: { gate: true, onPass: 'ticket-report' }, 'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } } } } } },
  },
} }
`,
})

export async function stoppedWhileBuilding(
  { onTestFinished }: TestContext,
  {
    supervisor,
    killed = 'with its sessions',
    setupLog,
  }: { supervisor: SupervisorKind; killed?: 'with its sessions' | 'alone'; setupLog?: string },
): Promise<CliProject> {
  const project = cliProject(gated(supervisor, setupLog), onTestFinished)
  project.claude.hang('build', '01')
  const run = project.start(['run', 'invoices', '--foreground'])
  await run.reached(() => project.claude.started('build', '01') === 1, {
    what: 'the session of build 01',
    signals: project.signals,
  })
  await run.reached(
    async () => (await project.bernard(['status', 'invoices'])).stdout.includes('ticket 01  build #1 in progress'),
    { what: 'build #1 of ticket 01 in progress', signals: project.signals },
  )
  if (killed === 'alone') {
    run.child.kill('SIGKILL')
    await run.closed
  } else {
    await project.crash(run)
  }
  return project
}
