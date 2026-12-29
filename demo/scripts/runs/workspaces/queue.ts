import { spawnSync } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fakeClaude } from '../../../../packages/cli/test/helpers/fakes/claude.ts'
import { scratchProject } from '../../../../packages/cli/test/helpers/projects/scratch-project.ts'
import { bernardCli } from '../../../../packages/cli/test/helpers/runs/bernard-cli.ts'

const LIMIT = 3
const TICKETS = ['01', '02', '03']

const project = scratchProject({
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local', maxWorkspaces: ${LIMIT} } },
  defaultPipeline: 'main',
}
`,
  pipelines: `export default { pipelines: {
  main: {
    upstream: { start: 'plan', steps: { plan: { prompt: 'Plan the feature.', onPass: 'tickets' }, tickets: { prompt: 'Cut the tickets.', onPass: 'DELIVER' } } },
    downstream: { start: 'report', steps: { report: { prompt: 'Report on the feature.', onPass: 'DONE' } } },
    delivery: { graphs: { ticket: { start: 'build', steps: { build: {
      command: 'exec "$HOME/build.sh"',
      onPass: 'report',
    }, report: { prompt: 'Report on the ticket.', onPass: 'DONE' } } } } },
  },
} }
`,
})
const recording = join(project.root, 'workspaces')
// The build of a ticket records when its workspace, the worktree it runs in, starts, and a watcher it leaves behind
// records when the worktree is gone: the end of the workspace's life, after the last step.
writeFileSync(
  join(project.root, 'build.sh'),
  `#!/bin/sh
name=$(basename "$PWD")
dir=$PWD
stamp() { echo "$(node -p 'Date.now()') $1 $name" >> "$HOME/workspaces"; }
stamp start
(while [ -d "$dir" ]; do sleep 0.02; done; stamp end) >/dev/null 2>&1 &
sleep 4
`,
  { mode: 0o755 },
)
const claude = fakeClaude(join(project.root, 'claude'))
claude.answerTickets(...TICKETS.map((id) => ({ id })))
const cli = bernardCli(project.cwd, {
  PATH: `${claude.bin}:${resolve(process.execPath, '..')}:/usr/local/bin:/usr/bin:/bin`,
  HOME: project.root,
  CLAUDE_CODE_OAUTH_TOKEN: 'token',
})
const cleanUp = async () => {
  await cli.stopAll()
  project.remove()
}
process.on('SIGINT', () => {
  void cleanUp().then(() => process.exit(130))
})

const stamp = (action: 'start' | 'end') => appendFileSync(recording, `${Date.now()} ${action} invoices\n`)
const countEnds = () =>
  readFileSync(recording, 'utf8')
    .split('\n')
    .filter((line) => line.includes(' end invoices-')).length
const status = async () => (await cli.bernard(['status', 'invoices'])).stdout
const queuedIn = (shown: string) =>
  TICKETS.find((ticket) => shown.includes(`ticket ${ticket}  build queued for a workspace slot`))
const inProgress = (shown: string, ticket: string) =>
  new RegExp(`ticket ${ticket} {2}build #\\d+ in progress`).test(shown)

try {
  stamp('start')
  const run = cli.start(['run', 'invoices', '--foreground'])
  let shown = ''
  await run.until(
    async () => {
      shown = await status()
      return queuedIn(shown) !== undefined
    },
    { what: 'a ticket queued for a workspace slot', timeout: 60_000 },
  )
  const queued = queuedIn(shown) ?? ''
  console.log(
    `==> bernard status invoices, with ${LIMIT} workspaces at most: ticket ${queued} is queued\n${shown.trim()}`,
  )

  await run.until(
    async () => {
      shown = await status()
      return inProgress(shown, queued)
    },
    { what: `ticket ${queued} in progress`, timeout: 60_000 },
  )
  console.log(`==> bernard status invoices, once a ticket frees its slot: ticket ${queued} runs\n${shown.trim()}`)

  const { code } = await run.closed
  for (let waited = 0; countEnds() < TICKETS.length; waited += 100) {
    if (waited >= 10_000) {
      throw new Error(`the end of every workspace was not recorded:\n${readFileSync(recording, 'utf8')}`)
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  stamp('end')
  console.log(`==> bernard run invoices: exit ${code}`)
  if (code !== 0) {
    throw new Error(`the run did not finish its three tickets:\n${run.output()}`)
  }

  console.log(`==> the workspaces that ran at once, against the limit of ${LIMIT}`)
  const checked = spawnSync(
    process.execPath,
    [join(import.meta.dirname, '..', '..', 'checks', 'workspaces-at-once.mjs'), recording, String(LIMIT)],
    { stdio: 'inherit' },
  )
  if (checked.status !== 0) {
    throw new Error(`more workspaces than the limit of ${LIMIT} ran at once`)
  }
} finally {
  await cleanUp()
}
