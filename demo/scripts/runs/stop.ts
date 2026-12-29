import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { loadConfig } from '../../../packages/cli/src/config.ts'
import { runSessionOf, startRunSession } from '../../../packages/cli/src/run/session.ts'
import { fakeClaude } from '../../../packages/cli/test/helpers/fakes/claude.ts'
import { alive } from '../../../packages/cli/test/helpers/machine/processes.ts'
import { scratchProject } from '../../../packages/cli/test/helpers/projects/scratch-project.ts'
import { bernardCli } from '../../../packages/cli/test/helpers/runs/bernard-cli.ts'
import { FeatureName } from '../../../packages/contracts/src/ids.ts'
import { jsonlTelemetry } from '../../../packages/telemetry/src/jsonl.ts'
import { createApi } from '../../../packages/viewer/server/api.ts'

const port = process.argv[2] ?? '4322'
const project = scratchProject({
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  branches: { feature: 'feat/{feature}-{slug}', ticket: 'feat/{feature}.{ticket}' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' } },
  defaultPipeline: 'main',
}
`,
  pipelines: `export default { pipelines: {
  main: {
    upstream: { start: 'plan', steps: { plan: { prompt: 'Plan the feature.', onPass: 'tickets' }, tickets: { prompt: 'Cut the tickets.', onPass: 'DELIVER' } } },
    downstream: { start: 'report', steps: { report: { prompt: 'Report on the feature.', onPass: 'DONE' } } },
    delivery: { graphs: { ticket: { start: 'build', steps: { build: {
      command: 'echo $$ >> build.pids; if [ "$(wc -l < build.pids)" -gt 1 ]; then exit 0; fi; exec sleep 600',
      onPass: 'ticket-report',
    }, 'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } } } } } },
  },
} }
`,
})
const claude = fakeClaude(join(project.root, 'claude'))
const env = {
  PATH: `${claude.bin}:${resolve(process.execPath, '..')}:/usr/local/bin:/usr/bin:/bin`,
  HOME: project.root,
  CLAUDE_CODE_OAUTH_TOKEN: 'token',
}
const cli = bernardCli(project.cwd, env)
const bin = resolve(import.meta.dirname, '..', '..', '..', 'dist', 'bin.mjs')
const view = spawn(process.execPath, [bin, 'view', '--port', port, '-C', project.cwd], {
  env,
  stdio: ['ignore', 'ignore', 'inherit'],
})
const url = `http://127.0.0.1:${port}`
let leaveRunHost = () => {}
const cleanUp = async () => {
  view.kill('SIGTERM')
  await cli.stopAll()
  leaveRunHost()
  project.remove()
}
process.on('SIGINT', () => {
  void cleanUp().then(() => process.exit(130))
})

const pidFile = join(project.cwd, 'tmp/factory/worktrees/invoices-01/build.pids')
const pids = () =>
  existsSync(pidFile) ? readFileSync(pidFile, 'utf8').trim().split('\n').filter(Boolean).map(Number) : []
const probe = async (done: () => boolean | Promise<boolean>) => {
  try {
    return await done()
  } catch {
    return false
  }
}
const until = async (what: string, done: () => boolean | Promise<boolean>) => {
  for (let waited = 0; !(await probe(done)); waited += 200) {
    if (view.exitCode !== null) {
      throw new Error(`bernard view ended before ${what}`)
    }
    if (waited > 60_000) {
      throw new Error(`timed out waiting for ${what}`)
    }
    await sleep(200)
  }
}
const statuses = async (): Promise<string[]> => {
  const runs: { feature: string; status: string }[] = await (await fetch(`${url}/api/runs`)).json()
  return runs.filter((run) => run.feature === 'invoices').map((run) => run.status)
}
const show = async (title: string) => console.log(`==> ${title}\n${JSON.stringify(await statuses())}`)

// The process a run session starts on the run host, played by a script: it takes the feature's lock in the run host's
// working copy, not in this checkout, and waits.
const FAKE_BERNARD = `#!/bin/bash
mkdir -p tmp/factory/locks
printf '{"pid":%s,"since":"%s"}' "$$" "$(date -u +%Y-%m-%dT%H:%M:%S.000Z)" > "tmp/factory/locks/$2.lock"
exec sleep 600
`

async function stopRunSession() {
  const { checkoutHost, killRunServer } = await import('../../../packages/cli/test/helpers/runs/run-sessions.ts')
  const { actionsOn } = await import('../../../packages/cli/test/helpers/runs/viewer-actions.ts')
  const payroll = FeatureName.parse('payroll')
  const runHost = join(project.root, 'run-host')
  mkdirSync(runHost)
  leaveRunHost = () => killRunServer(runHost)
  const fake = join(project.root, 'fake-bernard')
  writeFileSync(fake, FAKE_BERNARD)
  chmodSync(fake, 0o755)
  const host = checkoutHost(runHost, { bernard: [fake], env: { PATH: '/usr/bin:/bin', HOME: project.root } })
  const session = runSessionOf(await loadConfig(join(project.cwd, '.factory')), {
    root: runHost,
    host,
    feature: payroll,
  })
  const started = await startRunSession(session, { args: ['run', 'payroll'], forwarded: {} })
  if (started.state !== 'driving') {
    throw new Error(`the run session does not drive payroll: ${started.state}`)
  }
  console.log(
    `==> a run session drives payroll from process ${started.pid} in ${host.where}, whose lock is not this checkout's`,
  )
  const runs = jsonlTelemetry(join(project.cwd, 'tmp/factory/runs'))
  runs
    .start({ feature: payroll, command: 'run', pid: started.pid, startedAt: new Date().toISOString() })
    .append(
      { kind: 'trace' },
      JSON.stringify({ at: new Date().toISOString(), type: 'run.pipeline', pipelineName: 'main', pipeline: {} }),
    )

  const middleware = createApi(runs, { actions: await actionsOn(project, { createRunHost: async () => host }) })
  const viewer = createServer((request, response) => middleware(request, response, () => response.end()))
  await new Promise<void>((done) => viewer.listen(0, '127.0.0.1', done))
  const address = viewer.address()
  const api = `http://127.0.0.1:${typeof address === 'object' && address !== null ? address.port : 0}`
  try {
    const drivers = async (): Promise<{ feature: string; driver: { pid: number } }[]> =>
      (await fetch(`${api}/api/driven`)).json()
    const driven = await drivers()
    console.log(`==> GET /api/driven, asking the run host: ${JSON.stringify(driven)}`)
    if (!driven.some(({ feature, driver }) => feature === payroll && driver.pid === started.pid)) {
      throw new Error('the viewer does not list payroll driven by the run session, so it would offer no Stop')
    }
    const stopped = await fetch(`${api}/api/stop`, {
      method: 'POST',
      headers: { origin: api, 'content-type': 'application/json' },
      body: JSON.stringify({ feature: payroll }),
    })
    console.log(`==> POST /api/stop: ${stopped.status} ${await stopped.text()}`)
    const code = await started.ended()
    const after = await drivers()
    console.log(`==> the run session's process exit code ${code}, GET /api/driven: ${JSON.stringify(after)}`)
    if (code !== 143 || after.some(({ feature }) => feature === payroll)) {
      throw new Error('the viewer did not stop the run session on the run host')
    }
  } finally {
    viewer.closeAllConnections()
    viewer.close()
  }
}

try {
  await until('the viewer', statuses)
  const run = cli.start(['run', 'invoices', '--foreground'])
  await until('the build command', () => pids().length > 0 && statuses().then((found) => found.includes('running')))
  await show('GET /api/runs while the build command runs: running')

  const stopped = await fetch(`${url}/api/stop`, {
    method: 'POST',
    headers: { origin: url, 'content-type': 'application/json' },
    body: JSON.stringify({ feature: 'invoices' }),
  })
  console.log(`==> POST /api/stop: ${stopped.status} ${await stopped.text()}`)
  const { code } = await run.closed
  const stillAlive = pids().some(alive)
  console.log(`==> exit code ${code}, build command alive: ${stillAlive}`)
  const log = project.git('log', '--format=%s', 'feat/invoices.01')
  const crashed = log.includes('crash')
  console.log(`==> crash line in the ticket's log: ${crashed}`)
  if (code !== 143 || stillAlive || crashed) {
    throw new Error('the stopped run did not end as `kill <pid>` ends it')
  }
  await show('GET /api/runs once stopped: interrupted, so the page offers Reprendre')
  const stoppedStatuses = await statuses()
  if (stoppedStatuses.join() !== 'interrupted') {
    throw new Error(`the stopped run is not listed interrupted: ${JSON.stringify(stoppedStatuses)}`)
  }

  const resumed = await cli.bernard(['resume', 'invoices', '--foreground'])
  console.log(`==> bernard resume invoices: exit ${resumed.status}, the build command ran ${pids().length} times`)
  await show('GET /api/runs once resumed: the stopped run is interrupted, the resuming run done')
  const final = (await statuses()).sort()
  if (resumed.status !== 0 || pids().length !== 2 || final.join() !== 'done,interrupted') {
    throw new Error(`the resume did not finish the feature: ${JSON.stringify(final)}`)
  }

  if (spawnSync('bash', ['-c', 'command -v tmux'], { stdio: 'ignore' }).status === 0) {
    await stopRunSession()
  } else {
    console.log('==> skipped the run session on a run host: it needs tmux, which this machine lacks')
  }
} finally {
  await cleanUp()
}
