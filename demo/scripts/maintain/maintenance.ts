import { chmodSync, cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { init } from '../../../packages/cli/src/overlay/init.ts'
import { fakeClaude } from '../../../packages/cli/test/helpers/fakes/claude.ts'
import { fakeSteps } from '../../../packages/cli/test/helpers/fakes/steps.ts'
import { scratchProject } from '../../../packages/cli/test/helpers/projects/scratch-project.ts'
import { bernardCli } from '../../../packages/cli/test/helpers/runs/bernard-cli.ts'

const DAY = 24 * 60 * 60 * 1000
const COMMENTED = 'src/main.ts'
const APP = 'expense-maintenance[bot]'
const THREAD = {
  path: COMMENTED,
  line: 1,
  comments: ['Nothing says what this file starts: say it at the top.', 'Good point, in a next pull request.'],
}

const AUDIT = {
  advisories: {
    1106913: {
      module_name: 'lodash',
      severity: 'high',
      title: 'Command Injection in lodash',
      url: 'https://github.com/advisories/GHSA-35jh-r3h4-6jhm',
      patched_versions: '>=4.17.21',
      findings: [{ paths: ['.>lodash'] }],
    },
  },
}

const day = (offset: number) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10)

const project = scratchProject({
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Expense demo' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' } },
}
`,
})
const claude = fakeClaude(join(project.root, 'claude'))
const gh = fakeSteps(
  { root: project.root, claude },
  { signedInAs: APP, merged: [{ id: 41, mergedAt: new Date(Date.now() - DAY).toISOString(), threads: [THREAD] }] },
)
const cli = bernardCli(project.cwd, {
  PATH: `${claude.bin}:${resolve(process.execPath, '..')}:/usr/local/bin:/usr/bin:/bin`,
  HOME: project.root,
  CLAUDE_CODE_OAUTH_TOKEN: 'token',
})

function fakeAudit(report: { advisories: Record<string, unknown> }) {
  const pnpm = join(claude.bin, 'pnpm')
  writeFileSync(pnpm, `#!/bin/sh\necho '${JSON.stringify(report)}'\n`)
  chmodSync(pnpm, 0o755)
}

function seedApp() {
  cpSync(resolve(import.meta.dirname, '..', '..', 'app'), project.cwd, {
    recursive: true,
    filter: (path) => !['.factory', '.claude', '.env', 'node_modules'].includes(basename(path)),
  })
  const manifest = JSON.parse(readFileSync(join(project.cwd, 'package.json'), 'utf8'))
  manifest.dependencies.lodash = '4.17.20'
  writeFileSync(join(project.cwd, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  project.git('add', '-A')
  project.git('commit', '-q', '-m', 'feat: the expense app')
  project.git('push', '-q', 'origin', 'main')
  return manifest
}

function scriptSessions(feature: string, manifest: { dependencies: Record<string, string> }) {
  const ticket = (file: string, content: string) =>
    claude.write('tickets', { path: `docs/features/${feature}/tickets/${file}`, content })
  ticket(
    '03-vulnerabilities.md',
    `# Upgrade the vulnerable dependencies

## Scope

\`package.json\` and \`pnpm-lock.yaml\`.

## Acceptance criteria

1. \`lodash\` is upgraded from 4.17.20 to 4.17.21, which fixes the command injection of GHSA-35jh-r3h4-6jhm (high).
`,
  )
  ticket(
    '04-stale-comments.md',
    `# Apply the review comments left unresolved

## Scope

\`${COMMENTED}\`.

## Acceptance criteria

1. \`${COMMENTED}\` says at its top what it starts (https://github.test/o/r/pull/41).
`,
  )
  claude.fail('improve-app', 'nothing-to-fix')
  claude.answerTickets(
    { id: '01', title: 'Improve the app code', graph: 'app-hygiene' },
    { id: '03', title: 'Upgrade the vulnerable dependencies', graph: 'vulnerabilities' },
    { id: '04', title: 'Apply the review comments left unresolved', graph: 'review-comments' },
  )
  const upgraded = { ...manifest, dependencies: { ...manifest.dependencies, lodash: '4.17.21' } }
  claude.write('upgrade-dependencies', {
    ticket: '03',
    path: 'package.json',
    content: `${JSON.stringify(upgraded, null, 2)}\n`,
  })
  const commented = readFileSync(join(project.cwd, COMMENTED), 'utf8')
  claude.write('address-comments', {
    ticket: '04',
    path: COMMENTED,
    content: `// Starts the HTTP server of the expense app.\n${commented}`,
  })
  claude.commit('upgrade-dependencies')
  claude.commit('address-comments')
}

async function maintain(given?: string) {
  const named = given === undefined ? [] : [given]
  console.log(`==> bernard run ${[...named, ''].join(' ')}--pipeline maintenance`)
  const { status, output } = await cli.bernard(['run', ...named, '--pipeline', 'maintenance', '--foreground', '--yes'])
  const feature = given ?? output.match(/✓ feature (\S+)/)?.[1]
  if (status !== 0 || feature === undefined) {
    throw new Error(`the maintenance run exited ${status}:\n${output}`)
  }
  if (given === undefined) {
    console.log(`    ✓ feature ${feature}: bernard run named it, and asked nothing`)
  }
  project.git('fetch', '-q', 'origin')
  const scope = JSON.parse(
    project.git('show', `origin/bernard/records:docs/features/${feature}/.pipeline/feature/scope-1/handoff.json`),
  )
  console.log(`    the scope step looks back to ${scope.since}, and counts ${JSON.stringify(scope.counts)}`)
  return { feature, scope }
}

const recordsOf = (feature: string) => project.git('rev-parse', `origin/bernard/records:docs/features/${feature}`)

const pullRequests = () => gh().filter((call) => call[1] === 'pr' && call[2] === 'create')

function expect(what: string, holds: boolean) {
  if (!holds) {
    throw new Error(`expected ${what}`)
  }
}

try {
  const starter = join(project.root, 'starter')
  mkdirSync(starter)
  await init({ cwd: starter, harness: 'claude-code', forge: 'github', name: 'Expense demo' })
  console.log('==> bernard init --forge github writes .github/workflows/maintenance.yml')
  console.log(readFileSync(join(starter, '.github/workflows/maintenance.yml'), 'utf8').replace(/^/gm, '    '))

  const first = `maintenance-${day(0)}`
  fakeAudit(AUDIT)
  scriptSessions(first, seedApp())
  const { feature: named, scope } = await maintain()
  expect(`the first run of the day named ${first}, not ${named}`, named === first)
  expect('the vulnerability in the scope', scope.vulnerabilities.toFix[0]?.package === 'lodash')
  expect('the unresolved thread in the scope', scope.reviewThreads[0]?.path === COMMENTED)
  for (const file of ['01-app-hygiene.md', '03-vulnerabilities.md', '04-stale-comments.md']) {
    console.log(`==> ${file}`)
    const ticket = project.git('show', `origin/feat/${first}:docs/features/${first}/tickets/${file}`)
    console.log(ticket.replace(/^/gm, '    '))
  }
  console.log('==> each ticket went through the graph of its category')
  for (const session of claude.sessions().filter((line) => /^(upgrade-dependencies|address-comments) /.test(line))) {
    console.log(`    ${session}`)
  }
  console.log('==> each ticket ends on report, through the core segment ticket-report: its step ticket-report--report')
  for (const id of ['01', '03', '04']) {
    const attempts = project
      .git('ls-tree', '--name-only', `origin/bernard/records:docs/features/${first}/.pipeline/${id}`)
      .split('\n')
    expect(`ticket ${id} ended through ticket-report--report`, attempts.includes('ticket-report--report-1'))
    console.log(
      `    ${id}: ${attempts.filter((attempt) => /^(ready-for-review--publish|ticket-report)/.test(attempt)).join(' → ')}`,
    )
  }
  console.log('==> a pull request per ticket with a change, left open on main for the team')
  for (const call of pullRequests()) {
    const head = call[call.indexOf('--head') + 1]
    console.log(`    ${head} -> ${call[call.indexOf('--base') + 1]}`)
    console.log(project.git('diff', '--stat', 'origin/main', `origin/${head}`).replace(/^/gm, '      '))
  }
  expect('two pull requests', pullRequests().length === 2)
  expect(
    'no assignee from a GitHub App',
    pullRequests().every((call) => !call.includes('--assignee')),
  )
  console.log(`==> gh is signed in as ${APP}: they are assigned to nobody, since GitHub refuses an App as an assignee`)

  fakeAudit({ advisories: {} })
  claude.answerTickets()
  const records = recordsOf(first)
  const { feature: second } = await maintain()
  expect(`the second run of the day named ${first}-2, not ${second}`, second === `${first}-2`)
  expect(`the records of ${first} untouched by the second run`, recordsOf(first) === records)
  console.log(`==> the second run of the day is ${second}: the records of ${first} are as the first run left them`)

  const { scope: next } = await maintain(`maintenance-${day(1)}`)
  expect('no pull request for a day with no work', pullRequests().length === 2)
  expect('a lookback from the first run', next.since > scope.since)
  const graphs = next.hygiene.map(({ graph }: { graph: string }) => graph)
  expect('the tests no ticket read, without the app code', graphs.join() === 'test-hygiene')
  console.log('==> no ticket read the tests the first day: the next run brings back those files only')
  console.log('==> the next run looks back to the start of the first, and opens no pull request')
} finally {
  await cli.stopAll()
  project.remove()
}
