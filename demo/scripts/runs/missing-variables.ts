import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { scratchProject } from '../../../packages/cli/test/helpers/projects/scratch-project.ts'

const port = process.argv[2] ?? '4322'
const project = scratchProject({
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: {
    forge: { type: 'github' },
    runner: { type: 'local' },
    tracker: { type: 'github', statuses: { started: { Status: 'In progress' } } },
  },
  defaultPipeline: 'main',
}
`,
  pipelines: `export default { pipelines: {
  main: {
    upstream: { start: 'plan', steps: { plan: { prompt: 'Plan the feature.', onPass: 'tickets' }, tickets: { prompt: 'Cut the tickets.', onPass: 'DELIVER' } } },
    delivery: { graphs: { ticket: { start: 'report', steps: { report: { prompt: 'Report on the ticket.', onPass: 'DONE' } } } } },
  },
} }
`,
})
const bin = resolve(import.meta.dirname, '..', '..', '..', 'dist', 'bin.mjs')
const view = spawn(process.execPath, [bin, 'view', '--port', port, '-C', project.cwd], {
  env: {
    PATH: `${resolve(process.execPath, '..')}:/usr/local/bin:/usr/bin:/bin`,
    HOME: project.root,
    CLAUDE_CODE_OAUTH_TOKEN: 'token',
    GH_TOKEN: 'token',
  },
  stdio: ['ignore', 'ignore', 'inherit'],
})
const url = `http://127.0.0.1:${port}`
process.on('SIGINT', () => view.kill('SIGTERM'))
process.on('SIGTERM', () => view.kill('SIGTERM'))

async function served(): Promise<void> {
  for (let waited = 0; ; waited += 200) {
    try {
      await fetch(`${url}/api/runs`)
      return
    } catch (error) {
      if (view.exitCode !== null || waited > 20000) {
        throw error
      }
      await sleep(200)
    }
  }
}

const closed = once(view, 'exit')
try {
  await served()
  console.log('==> POST /api/run of the issue 331, with GITHUB_TRACKER_REPO and GITHUB_TRACKER_PROJECT unset: refused')
  const answer = await fetch(`${url}/api/run`, {
    method: 'POST',
    headers: { origin: url, 'content-type': 'application/json' },
    body: JSON.stringify({ launch: 'demo', feature: '331', fresh: false }),
  })
  console.log(answer.status, JSON.stringify(await answer.json(), null, 2))
  console.log(`==> launch 331 on http://localhost:${port} to see it with its link to the guide. Ctrl+C stops.`)
  await closed
} finally {
  view.kill('SIGTERM')
  project.remove()
}
