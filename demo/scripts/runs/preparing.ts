import { spawn } from 'node:child_process'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { lockOf, takeFeature } from '../../../packages/cli/src/processes/lock.ts'
import { scratchProject } from '../../../packages/cli/test/helpers/projects/scratch-project.ts'
import { FeatureName } from '../../../packages/contracts/src/ids.ts'
import { jsonlTelemetry } from '../../../packages/telemetry/src/jsonl.ts'

const port = process.argv[2] ?? '4322'
const project = scratchProject({
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' }, telemetry: { type: 'jsonl', dir: '../runs' } },
  defaultPipeline: 'main',
}
`,
  pipelines: `export default { pipelines: {
  main: {
    upstream: { start: 'plan', steps: { plan: { prompt: 'Plan the feature.', onPass: 'tickets' }, tickets: { prompt: 'Cut the tickets.', onPass: 'DELIVER' } } },
    delivery: { graphs: { ticket: { start: 'build', steps: { build: { prompt: 'Build it.', onPass: 'report' }, report: { prompt: 'Report on the ticket.', onPass: 'DONE' } } } } },
  },
} }
`,
})

const bin = resolve(import.meta.dirname, '..', '..', '..', 'dist', 'bin.mjs')
const view = spawn(process.execPath, [bin, 'view', '--port', port, '-C', project.cwd], {
  stdio: ['ignore', 'ignore', 'inherit'],
})
let release = () => {}
const stop = () => {
  release()
  view.kill('SIGTERM')
  project.remove()
}
process.on('SIGINT', () => {
  stop()
  process.exit(130)
})

const runs = async (): Promise<unknown> => (await fetch(`http://127.0.0.1:${port}/api/runs`)).json()
const show = async (title: string) => {
  console.log(`==> ${title}`)
  console.log(JSON.stringify(await runs(), null, 2))
}

try {
  for (let waited = 0; ; waited += 200) {
    try {
      await runs()
      break
    } catch (error) {
      if (view.exitCode !== null || waited > 20000) {
        throw error
      }
      await sleep(200)
    }
  }

  console.log(
    '==> bernard run opens its run, before its workspace is created: the run is in the telemetry from then on',
  )
  release = takeFeature(
    lockOf({ root: project.cwd, scratch: 'tmp/factory' }, FeatureName.parse('expense-reports')),
    () => 'held',
  )
  const writer = jsonlTelemetry(join(project.root, 'runs')).start({
    feature: 'expense-reports',
    command: 'run',
    pid: process.pid,
    startedAt: new Date().toISOString(),
  })
  const event = (fields: object) =>
    writer.append(
      { kind: 'trace' },
      JSON.stringify({ at: new Date().toISOString(), type: 'environment', where: '262-plan', ...fields }),
    )
  event({ action: 'create' })
  event({ action: 'wait', waited: 1.5 })
  await show('GET /api/runs while the workspace is created: the feature is there, preparing, with its environment line')

  writer.append(
    { kind: 'trace' },
    JSON.stringify({
      at: new Date().toISOString(),
      type: 'run.pipeline',
      pipelineName: 'main',
      pipeline: {},
      harness: 'claude-code',
    }),
  )
  await show('GET /api/runs once the run writes its pipeline: running')
} finally {
  stop()
}
