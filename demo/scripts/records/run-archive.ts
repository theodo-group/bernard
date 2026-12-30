import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { templateFolder } from '../../../packages/cli/src/adapters/coder/template-folder.ts'
import { fakeClaude } from '../../../packages/cli/test/helpers/fakes/claude.ts'
import { coderEnv, fakeCoder } from '../../../packages/cli/test/helpers/fakes/coder.ts'
import { scratchProject } from '../../../packages/cli/test/helpers/projects/scratch-project.ts'
import { bernardCli } from '../../../packages/cli/test/helpers/runs/bernard-cli.ts'
import { seen } from '../../../packages/cli/test/helpers/runs/changes.ts'

const FEATURE = 'invoices'
const HOST = `${FEATURE}-plan`
const BRANCH = 'bernard/runs'
const port = process.argv[2] ?? '4323'

const CREATING_CODER = (dir: string, version: string) => `#!/bin/sh
case "$1 $2" in
  'whoami ') exit 0 ;;
  'templates list') echo '[{"Template":{"name":"bernard","active_version_id":"v1"}}]'; exit 0 ;;
  'templates versions') echo '[{"TemplateVersion":{"id":"v1","name":"${version}"}}]'; exit 0 ;;
esac
if [ "$1" = create ]; then
  name="$2"; shift 2
  while [ $# -gt 0 ]; do
    case "$1" in --parameter) case "$2" in repo=*) repo="\${2#repo=}" ;; branch=*) branch="\${2#branch=}" ;; base=*) base="\${2#base=}" ;; esac; shift ;; esac
    shift
  done
  home='${dir}/workspaces'/"$name"
  mkdir -p "$home"
  git clone -q "$repo" "$home/work"
  cd "$home/work"
  git config user.email factory@example.com
  git config user.name factory
  if git ls-remote --exit-code --heads origin "$branch" >/dev/null 2>&1; then git checkout -q -B "$branch" "origin/$branch"; else git checkout -q --no-track -b "$branch" "origin/$base"; fi
  exit 0
fi
if [ "$1" = delete ]; then echo "delete $2 $3" >> '${dir}/coder.log'; touch '${dir}/deleted-'"$2"; fi
exec '${dir}/bin/coder-base' "$@"
`

const project = scratchProject({
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'coder', template: 'bernard', repo: '__ORIGIN__' }, telemetry: { type: 'branch' } },
  defaultPipeline: 'main',
}
`,
  pipelines: `export default { pipelines: {
  main: {
    upstream: { start: 'plan', steps: { plan: { prompt: 'Plan the feature.', onPass: 'tickets' }, tickets: { prompt: 'Cut the tickets.', onPass: 'DELIVER' } } },
    downstream: { start: 'report', steps: { report: { prompt: 'Report on the feature.', onPass: 'DONE' } } },
    delivery: { graphs: { ticket: { start: 'build', steps: { build: { command: 'true', onPass: 'ticket-report' }, 'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } } } } } },
  },
} }
`,
})
const origin = join(project.root, 'origin.git')
const configFile = join(project.cwd, '.factory/factory.config.ts')
writeFileSync(configFile, readFileSync(configFile, 'utf8').replace('__ORIGIN__', origin))
project.git('add', '-A')
project.git('commit', '-q', '-m', 'the origin')
project.git('push', '-q', 'origin', 'main')

const coderDir = fakeCoder()
renameSync(join(coderDir, 'bin/coder'), join(coderDir, 'bin/coder-base'))
writeFileSync(
  join(coderDir, 'bin/coder'),
  CREATING_CODER(coderDir, templateFolder({ root: project.cwd, scratch: 'tmp/factory' }, undefined).version),
)
chmodSync(join(coderDir, 'bin/coder'), 0o755)
const claude = fakeClaude(join(project.root, 'claude'))
claude.answerTickets({ id: '01' })
const env = {
  ...coderEnv(coderDir),
  PATH: `${claude.bin}:${resolve(process.execPath, '..')}:${coderEnv(coderDir).PATH}`,
  HOME: project.root,
  CLAUDE_CODE_OAUTH_TOKEN: 'token',
}
const hostDeleted = join(coderDir, `deleted-${HOST}`)
const cli = bernardCli(project.cwd, env)
const ok = (what: string, holds: boolean) => {
  console.log(`${holds ? 'ok  ' : 'FAIL'} ${what}`)
  if (!holds) {
    throw new Error(`not shown: ${what}`)
  }
}
const remote = (...args: string[]) => execFileSync('git', ['-C', origin, ...args], { encoding: 'utf8' }).trim()
const deletions = () =>
  existsSync(join(coderDir, 'coder.log')) ? readFileSync(join(coderDir, 'coder.log'), 'utf8').trim().split('\n') : []

try {
  console.log('==> (a) the demo project archives its telemetry on a branch of its remote')
  ok('telemetry is the branch adapter', readFileSync(configFile, 'utf8').includes("telemetry: { type: 'branch' }"))

  console.log(`==> (b) the run is driven as if hosted in its feature's workspace, ${HOST}, on a fake coder`)
  const run = cli.start(['run', FEATURE, '--foreground'], { CODER_WORKSPACE_NAME: HOST })
  const { code } = await run.closed
  const exitedAt = Date.now()
  if (code !== 0) {
    console.log(run.output())
  }
  ok(`the run delivered the feature (exit ${code})`, code === 0)
  ok(
    'the run said the workspace waits for its exit',
    run.output().includes(`workspace ${HOST} is deleted once this run has exited`),
  )
  ok(`${HOST} was not deleted while the run lived`, !existsSync(hostDeleted))

  console.log(`==> (c) ${BRANCH} on the remote holds the run's trace, with no attempt log`)
  const files = remote('ls-tree', '-r', '--name-only', BRANCH).split('\n')
  const [archivedRun = ''] = files[0]?.split('/') ?? []
  ok(`the branch holds ${archivedRun}/events.jsonl`, files.includes(`${archivedRun}/events.jsonl`))
  ok('no attempts/ on the branch', !files.some((file) => file.includes('attempts/')))
  const trace = remote('show', `${BRANCH}:${archivedRun}/events.jsonl`).split('\n')
  const end = JSON.parse(trace.at(-1) ?? '{}')
  ok('the trace ends with run.end done', end.type === 'run.end' && end.status === 'done')
  ok(
    'the commit reads run <run>: <feature> done',
    remote('log', '-1', '--format=%s', BRANCH) === `run ${archivedRun}: ${FEATURE} done`,
  )

  console.log('==> (d) the fake coder deletes the workspace after the run has exited, and after the grace')
  console.log(`    waiting for the delete of ${HOST}, a few seconds after the run's exit: Ctrl+C if it never comes`)
  await seen(coderDir, () => existsSync(hostDeleted))
  ok(`the fake coder recorded: ${deletions().join(' | ')}`, deletions().includes(`delete ${HOST} --yes`))
  const deletedAt = statSync(hostDeleted).mtimeMs
  ok(`the delete came after the run exited, ${Math.round(deletedAt - exitedAt)} ms after`, deletedAt >= exitedAt)

  console.log('==> (e) bernard view restores the run from the branch when the local copy is cut before run.end')
  const runs = join(project.cwd, 'tmp/factory/runs', archivedRun)
  const local = join(runs, 'events.jsonl')
  ok('the local copy exists', existsSync(local))
  writeFileSync(local, `${readFileSync(local, 'utf8').trim().split('\n').slice(0, -1).join('\n')}\n`)
  const view = cli.start(['view', '--port', String(port)])
  const statuses = async (): Promise<string[]> => {
    try {
      const all: { feature: string; status: string }[] = await (await fetch(`http://127.0.0.1:${port}/api/runs`)).json()
      return all.filter((entry) => entry.feature === FEATURE).map((entry) => entry.status)
    } catch {
      return []
    }
  }
  await view.reached(async () => (await statuses()).includes('done'), {
    what: 'the viewer to list the run done',
    signals: [runs],
  })
  ok(`GET /api/runs lists the run done (livré): ${(await statuses()).join()}`, (await statuses()).join() === 'done')
  await cli.crash(view)
} finally {
  await cli.stopAll()
  project.remove()
}
