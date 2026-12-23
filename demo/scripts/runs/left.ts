import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fakeClaude } from '../../../packages/cli/test/helpers/fakes/claude.ts'
import { scratchProject } from '../../../packages/cli/test/helpers/projects/scratch-project.ts'
import { bernardCli } from '../../../packages/cli/test/helpers/runs/bernard-cli.ts'
import type { ActorView } from '../../../packages/orchestrator/src/status/standing.ts'
import { featureSummaries } from '../../../packages/telemetry/src/runs/features.ts'

const port = process.argv[2] ?? '4323'
const project = scratchProject({
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' } },
  defaultPipeline: 'main',
}
`,
  pipelines: `export default { pipelines: {
  main: {
    upstream: { start: 'plan', steps: { plan: { prompt: 'Plan the feature.', onPass: 'tickets' }, tickets: { prompt: 'Cut the tickets.', onPass: 'DELIVER' } } },
    delivery: { graphs: { ticket: { start: 'build', steps: { build: {
      command: 'echo started >> build.log; exec sleep 600',
      onPass: 'report',
    }, report: { prompt: 'Report on the ticket.', onPass: 'DONE' } } } } },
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
const cleanUp = async () => {
  view.kill('SIGTERM')
  await cli.stopAll()
  project.remove()
}
process.on('SIGINT', () => {
  void cleanUp().then(() => process.exit(130))
})

interface Run {
  feature: string
  status: string
  actors: { actor: string; view: ActorView }[]
}
const runs = async (): Promise<Run[]> => {
  const listed: Run[] = await (await fetch(`${url}/api/runs`)).json()
  return listed.filter((run) => run.feature === 'invoices')
}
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
const ticketView = async (): Promise<{ run: Run; view: ActorView } | undefined> => {
  for (const run of await runs()) {
    const actor = run.actors.find((found) => found.actor === 'ticket-01')
    if (actor?.view.state === 'running') {
      return { run, view: actor.view }
    }
  }
  return undefined
}

try {
  await until('the viewer', runs)
  const run = cli.start(['run', 'invoices', '--foreground'])
  await until('the build command', async () => {
    const logged = existsSync(join(project.cwd, 'tmp/factory/worktrees/invoices-01/build.log'))
    return logged && (await ticketView()) !== undefined
  })
  console.log('==> the run is stopped from the viewer while the build command runs')
  const stopped = await fetch(`${url}/api/stop`, {
    method: 'POST',
    headers: { origin: url, 'content-type': 'application/json' },
    body: JSON.stringify({ feature: 'invoices' }),
  })
  if (!stopped.ok) {
    throw new Error(`POST /api/stop: ${stopped.status} ${await stopped.text()}`)
  }
  await run.closed
  await until('the viewer to list the run as no longer running', async () => (await runs())[0]?.status !== 'running')

  const status = await cli.bernard(['status', 'invoices'])
  console.log(`==> bernard status invoices\n${status.output.trim()}`)
  const found = await ticketView()
  if (found === undefined) {
    throw new Error('the viewer shows no running ticket in the stopped run')
  }
  const listed: Parameters<typeof featureSummaries>[0] = await (await fetch(`${url}/api/runs`)).json()
  const dot = featureSummaries(listed)
    .find((summary) => summary.feature === 'invoices')
    ?.tickets.find((ticket) => ticket.id === '01')
  console.log(
    `==> GET /api/runs: run ${found.run.status}, ticket-01 view ${found.view.state}, the home page draws its dot ${dot?.state}`,
  )
  if (!/build #1 left by a stopped run/.test(status.output) || dot?.state !== 'left') {
    throw new Error('the CLI and the viewer do not both read the ticket left')
  }
  console.log('==> the CLI and the viewer both read ticket 01 left at build #1')
} finally {
  await cleanUp()
}
