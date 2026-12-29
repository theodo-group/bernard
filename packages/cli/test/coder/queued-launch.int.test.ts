import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { cliProject } from '#cli-test/helpers/projects/cli-project.ts'

const ON_CODER = {
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: {
    forge: { type: 'github' },
    runner: { type: 'coder', template: 'bernard', repo: 'org/repo', maxWorkspaces: 2 },
  },
  defaultPipeline: 'main',
}
`,
  pipelines: `export default { pipelines: {
  main: {
    upstream: { start: 'plan', steps: { plan: { prompt: 'plan', onPass: 'tickets' }, tickets: { prompt: 'tickets', onPass: 'DELIVER' } } },
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } },
    delivery: { graphs: { ticket: { start: 'build', steps: { build: { prompt: 'build', onPass: 'report' }, report: { prompt: 'report', onPass: 'DONE' } } } } },
  },
} }
`,
}

const FULL_CODER = `#!/bin/sh
case "$1 $2" in
  'templates list') echo '[]' ;;
  'list --output') echo '[{"name":"orders-plan","template_name":"bernard","latest_build":{"status":"running"}}]' ;;
esac
`

it('a launch on Coder that finds no free feature slot prints its place in the queue', { timeout: 90_000 }, async ({
  onTestFinished,
}) => {
  const project = cliProject(ON_CODER, onTestFinished)
  const bin = join(project.root, 'coder-bin')
  mkdirSync(bin)
  writeFileSync(join(bin, 'coder'), FULL_CODER, { mode: 0o755 })

  const launch = project.start(['run', 'invoices', '--yes'], {
    PATH: `${bin}:${project.env.PATH}`,
    GH_TOKEN: 'token',
  })
  await launch.until(() => launch.output().includes('queued: place 1 of 1'), {
    what: 'its place in the queue',
    timeout: 60_000,
  })
  launch.child.kill('SIGINT')
  const { code } = await launch.closed

  expect(code, launch.output()).toBe(1)
  expect(launch.output()).toContain('launch dropped: not started')
})
