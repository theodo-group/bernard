import { spawn } from 'node:child_process'
import { rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fakeClaude } from '../../../packages/cli/test/helpers/fakes/claude.ts'
import { scratchProject } from '../../../packages/cli/test/helpers/projects/scratch-project.ts'
import { bernardCli } from '../../../packages/cli/test/helpers/runs/bernard-cli.ts'

const CONFIG = `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' } },
  defaultPipeline: 'main',
}
`

const PIPELINES = `export default { pipelines: {
  main: {
    upstream: { start: 'plan', steps: { plan: { prompt: 'Plan the feature.', onPass: 'tickets' }, tickets: { prompt: 'Cut the tickets.', onPass: 'DELIVER' } } },
    downstream: { start: 'report', steps: { report: { prompt: 'Report on the feature.', onPass: 'DONE' } } },
    scopes: { build: { write: ['src/**'] } },
    delivery: { graphs: { ticket: { start: 'build', steps: { build: { prompt: 'Build it.', onPass: 'review' }, review: { gate: true, onPass: 'ticket-report' }, 'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } } } } } },
  },
} }
`

const project = scratchProject({ config: CONFIG, pipelines: PIPELINES })
const claude = fakeClaude(join(project.root, 'claude'))
const env = {
  PATH: `${claude.bin}:${resolve(process.execPath, '..')}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin`,
  HOME: project.root,
  CLAUDE_CODE_OAUTH_TOKEN: 'token',
}
claude.answerTickets({ id: '01' })
claude.write('build', { path: '.github/workflows/x.yml', content: 'name: ci\n' })
claude.write('build', { path: 'src/app.ts', content: 'export {}\n' })

const stalled = await bernardCli(project.cwd, env).bernard(['run', 'invoices', '--foreground'])
process.stdout.write(stalled.output)
rmSync(join(project.root, 'claude/writes'), { recursive: true })

const bin = resolve(import.meta.dirname, '..', '..', '..', 'dist', 'bin.mjs')
const view = spawn(process.execPath, [bin, 'view', ...process.argv.slice(2), '-C', project.cwd], {
  env,
  stdio: 'inherit',
})
const stop = () => view.kill('SIGTERM')
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
view.on('close', (code) => {
  project.remove()
  process.exit(code ?? 0)
})
