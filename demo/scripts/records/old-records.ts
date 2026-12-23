import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fakeClaude } from '../../../packages/cli/test/helpers/fakes/claude.ts'
import { scratchProject } from '../../../packages/cli/test/helpers/projects/scratch-project.ts'
import { commitRecordsOnRemote } from '../../../packages/cli/test/helpers/records/records-on-remote.ts'
import { PAST_TRACES } from '../../../packages/testing/src/past-traces.ts'

const port = process.argv[2] ?? '4324'
const project = scratchProject({
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' } },
}
`,
})
const at = '2026-11-19T10:00:00.000Z'
const passed = (step: string, outcome: object = {}) => ({
  at,
  kind: 'result',
  step,
  attempt: 1,
  outcome: { result: 'passed', openQuestions: [], ...outcome },
})
const log = (...lines: object[]) => lines.map((line) => `${JSON.stringify(line)}\n`).join('')
const pipeline = {
  upstream: [{ id: 'plan', mode: 'auto' }],
  delivery: {
    graphs: {
      ticket: {
        start: 'implement',
        steps: { implement: { onPass: 'pull-request' }, 'pull-request': { onPass: 'DONE' } },
      },
    },
  },
}
const checksRed = {
  at,
  kind: 'result',
  step: 'implement',
  attempt: 1,
  outcome: { result: 'failed', failureClass: 'checks-red', error: 'the types do not check', openQuestions: [] },
}
const ticket = log(checksRed, { ...passed('implement'), attempt: 2 }, passed('pull-request'))
const testsRed = { ...checksRed, outcome: { ...checksRed.outcome, failureClass: 'tests-red', error: 'a test fails' } }
const withSkills = {
  baseBranch: 'main',
  upstream: { start: 'tickets', steps: { tickets: { skill: 'bugfix-tickets', onPass: 'DELIVER' } } },
  delivery: {
    pullRequests: 'per-feature',
    graphs: {
      ticket: {
        start: 'implement',
        steps: { implement: { onPass: 'wrap-up' }, 'wrap-up': { skill: 'report', onPass: 'DONE' } },
      },
    },
  },
}
commitRecordsOnRemote(project.cwd, {
  files: {
    'docs/features/118/.pipeline/feature/log.jsonl': log(
      { at, kind: 'start', name: 'feature', pipeline },
      passed('plan', {
        slug: 'invoice-export',
        openQuestions: [{ id: 'currency', question: 'Which currency do the totals use?', options: ['EUR', 'USD'] }],
      }),
      passed('tickets', {
        tickets: [
          { id: '01', dependsOn: [] },
          { id: '02', dependsOn: ['01'] },
        ],
      }),
    ),
    'docs/features/118/.pipeline/01/log.jsonl': ticket,
    'docs/features/118/.pipeline/02/log.jsonl': ticket,
    'docs/features/119/.pipeline/feature/log.jsonl': log(
      { at, kind: 'start', name: 'bugfix', factory: { version: '0.1.4' }, pipeline: withSkills },
      passed('tickets', { tickets: [{ id: '01', dependsOn: [] }] }),
    ),
    'docs/features/119/.pipeline/01/log.jsonl': log(passed('implement')),
    'docs/features/120/.pipeline/feature/log.jsonl': log(
      { at, kind: 'start', name: 'feature', pipeline },
      passed('plan', { slug: 'receipt-scan' }),
      passed('tickets', { tickets: [{ id: '01', dependsOn: [] }] }),
    ),
    'docs/features/120/.pipeline/01/log.jsonl': log(
      testsRed,
      { ...passed('implement'), attempt: 2 },
      passed('pull-request'),
    ),
  },
  message: 'a record of v0.1.3',
})
const optimiseFile = join(project.cwd, 'docs', 'features', '120', 'optimise.json')
const commitOptimiseFile = (file: object, message: string) => {
  writeFileSync(optimiseFile, JSON.stringify(file))
  project.git('add', '-A')
  project.git('commit', '-q', '-m', message)
  project.git('push', '-q', 'origin', 'main')
}
mkdirSync(join(project.cwd, 'docs', 'features', '120'), { recursive: true })
commitOptimiseFile(
  {
    analysedAt: '2026-11-20T10:00:00.000Z',
    causes: [{ step: 'implement', failureClass: 'tests-red', rank: 'major', action: 'none', reason: 'minor' }],
  },
  'chore(optimise): the analysis of v0.1.3',
)

const run = '20261119-100000'
const runDir = join(project.cwd, 'tmp', 'factory', 'runs', run)
mkdirSync(runDir, { recursive: true })
writeFileSync(
  join(runDir, 'run.json'),
  JSON.stringify({ feature: '118', command: 'run', pid: 1, startedAt: '2026-11-19T10:00:00.000Z' }),
)
writeFileSync(join(runDir, 'events.jsonl'), `${(PAST_TRACES['v0.1.3'] ?? []).join('\n')}\n`)

const claude = fakeClaude(join(project.root, 'claude'))
const bin = resolve(import.meta.dirname, '..', '..', '..', 'dist', 'bin.mjs')
const env = {
  PATH: `${claude.bin}:${resolve(process.execPath, '..')}:/usr/local/bin:/usr/bin:/bin`,
  HOME: project.root,
  CLAUDE_CODE_OAUTH_TOKEN: 'token',
}
const bernard = (...args: string[]) => {
  const { stdout, stderr } = spawnSync(process.execPath, [bin, ...args, '-C', project.cwd], { env, encoding: 'utf8' })
  console.log(`$ bernard ${args.join(' ')}`)
  return { stdout, stderr }
}
const { causes, features: live, skipped } = JSON.parse(bernard('optimise', 'digest').stdout)
console.log(JSON.stringify({ causes, features: live, skipped }, null, 2))
if (!live.includes('120') || skipped.some(({ feature }: { feature: string }) => feature === '120')) {
  throw new Error('the feature whose optimise.json v0.1.3 wrote is not analysed again')
}
const testsRedCause = (found: { key: string; features: string[] }[]) =>
  found.find(({ key }) => key === 'failure:implement:tests-red')?.features.includes('120') === true
if (!testsRedCause(causes)) {
  throw new Error('the digest did not find the cause failure:implement:tests-red of 120')
}
commitOptimiseFile({ analysedAt: '2026-12-01T10:00:00.000Z', causes: [] }, 'chore(optimise): analyse the features')
const replaced = JSON.parse(bernard('optimise', 'digest').stdout)
console.log(JSON.stringify({ causes: replaced.causes, features: replaced.features }, null, 2))
if (replaced.features.includes('120') || testsRedCause(replaced.causes) || replaced.causes.length !== 1) {
  throw new Error('the feature whose optimise.json was replaced is analysed again')
}
console.log(bernard('status').stdout)
console.log(bernard('resume', '118').stderr)
const refusal = bernard('resume', '119').stderr
console.log(refusal)
if (!refusal.includes('whose agent steps ran skills')) {
  throw new Error('the resume of the feature whose steps ran skills does not say so')
}

const view = spawn(process.execPath, [bin, 'view', '--port', port, '-C', project.cwd], {
  env,
  stdio: ['ignore', 'ignore', 'inherit'],
})
const stop = (code: number) => {
  view.kill('SIGTERM')
  project.remove()
  process.exit(code)
}
process.on('SIGINT', () => stop(0))
process.on('SIGTERM', () => stop(0))

const url = `http://127.0.0.1:${port}`
async function features(): Promise<{ feature: string; state: string; past?: object }[]> {
  for (let tries = 0; tries < 60; tries++) {
    const response = await fetch(`${url}/api/project?reading=demo`).catch(() => undefined)
    if (response?.ok) {
      return (await response.json()).features
    }
    await sleep(500)
  }
  throw new Error(`bernard view did not answer on ${url}`)
}

try {
  const listed = await features()
  const old = listed.find(({ feature }) => feature === '118')
  const skilled = listed.find(({ feature }) => feature === '119')
  console.log(JSON.stringify([old, skilled], null, 2))
  if (old?.past === undefined || old.state !== 'done' || causes.length !== 2) {
    throw new Error('the old feature has no row, is not done, or the digest did not find the causes of 118 and 120')
  }
  if (skilled === undefined) {
    throw new Error('the feature whose steps ran skills has no row')
  }
  const runs = await (await fetch(`${url}/api/runs`)).json()
  const trace = runs.find((summary: { id: string }) => summary.id === run)
  console.log(JSON.stringify(trace, ['id', 'pipelineName', 'status', 'steps', 'step', 'tickets', 'title'], 2))
  if (trace?.pipelineName !== 'default' || trace.status !== 'done' || trace.steps.length !== 2) {
    throw new Error('the run v0.1.3 traced is not listed with its pipeline, its status and its steps')
  }
  console.log(`\n✓ ${url} lists the feature with the run v0.1.3 traced, its steps and its ticket.`)
  console.log(`✓ ${url}/features/118?run=${run} shows that run.`)
  if (!process.stdin.isTTY) {
    stop(0)
  }
  console.log('Ctrl+C stops the viewer.')
} catch (error) {
  console.error(error)
  stop(1)
}
