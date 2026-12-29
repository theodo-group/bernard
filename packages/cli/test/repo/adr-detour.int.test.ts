import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it, type TestContext } from 'vitest'
import { fakeSteps } from '#cli-test/helpers/fakes/steps.ts'
import { type CliProject, cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { recordFile } from '#cli-test/helpers/records/records-on-remote.ts'

const FACTORY = join(import.meta.dirname, '../../../../.factory')
const BRANCH = 'feat/invoices'
const ADR = 'docs/adr/0001-pay-by-card.md'
const PLAN = 'docs/features/invoices/plan.md'
const WITHIN = { timeout: 60_000 }

const adr = (status: string, body = 'Pay by card.') => `# Pay by card\n\n${status} · 2026-12-22\n\n${body}\n`

/** A project whose upstream is this repo's own, with its two scripts, and a delivery of one step. */
const DETOUR = {
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' } },
  defaultPipeline: 'main',
}
`,
  pipelines: `import repo from '${FACTORY}/pipelines.ts'

export default { pipelines: {
  main: {
    upstream: repo.pipelines.feature.upstream,
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } },
    delivery: { graphs: { ticket: { start: 'build', steps: { build: { prompt: 'build', onPass: 'ticket-report' }, 'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } } } } } },
  },
}, segments: repo.segments }
`,
}

function detourProject(onTestFinished: TestContext['onTestFinished']) {
  const project = cliProject(DETOUR, onTestFinished)
  mkdirSync(join(project.cwd, '.factory/scripts'))
  for (const script of ['proposed-adrs.sh', 'accept-adrs.sh']) {
    copyFileSync(join(FACTORY, 'scripts', script), join(project.cwd, '.factory/scripts', script))
  }
  project.git('add', '-A')
  project.git('commit', '-q', '-m', 'the scripts of the detour')
  project.git('push', '-q', 'origin', 'main')
  fakeSteps(project, {})
  project.claude.write('plan', { path: PLAN, content: 'The plan.\n' })
  return project
}

const origin = (project: CliProject, ...args: string[]) =>
  execFileSync('git', ['--git-dir', join(project.root, 'origin.git'), ...args], { encoding: 'utf8' })

/** The file on the feature's branch on origin, or undefined when the branch does not hold it. */
const onOrigin = (project: CliProject, path: string) =>
  origin(project, 'ls-tree', '--name-only', BRANCH, '--', path).trim() === ''
    ? undefined
    : origin(project, 'show', `${BRANCH}:${path}`)

/** The subjects of the commits of the feature's branch on origin, the newest first. */
const commitsOnOrigin = (project: CliProject) => origin(project, 'log', '--format=%s', BRANCH).trim().split('\n')

const inWorkingCopy = (project: CliProject, path: string) =>
  readFileSync(join(project.cwd, 'tmp/factory/worktrees/invoices', path), 'utf8')

/** A human's own clone, which commits the files and pushes them to the feature's branch. */
function pushByHand(project: CliProject, files: Record<string, string>) {
  const clone = join(project.root, 'human')
  execFileSync('git', ['clone', '-q', '-b', BRANCH, join(project.root, 'origin.git'), clone])
  const git = (...args: string[]) => execFileSync('git', args, { cwd: clone, encoding: 'utf8' })
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(clone, path)), { recursive: true })
    writeFileSync(join(clone, path), content)
  }
  git('add', '-A')
  git('-c', 'user.name=Ada', '-c', 'user.email=ada@example.com', 'commit', '-q', '-m', 'docs: rework the ADR by hand')
  git('push', '-q', 'origin', BRANCH)
}

/** Runs the feature until it waits at the gate, its plan having written a `Proposed` ADR. */
async function waitingForReview(project: CliProject) {
  project.claude.write('plan', { path: ADR, content: adr('Proposed') })
  const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])
  expect(status, output).toBe(1)
  expect(output).toContain('upstream  waiting on a human at adr--review')
}

/** Resumes the feature with the answer, and returns once its `tickets` session started, which hangs until released. */
async function resumedUntilTickets(project: CliProject, answer: string[]) {
  project.claude.hang('tickets')
  const run = project.start(['resume', 'invoices', ...answer, '--foreground'])
  await run.until(() => project.claude.started('tickets') === 1, { what: 'the session of tickets', ...WITHIN })
  return run
}

async function delivered(project: CliProject, run: ReturnType<CliProject['start']>) {
  project.claude.release('tickets')
  const { code } = await run.closed
  expect(code, run.output()).toBe(0)
  expect(run.output()).toContain('feature delivered')
}

describe.concurrent('the ADR review detour of the feature upstream', { timeout: 180_000 }, () => {
  it('goes from plan to tickets with no wait when the plan writes no ADR', async ({ onTestFinished }) => {
    const project = detourProject(onTestFinished)

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])

    expect(status, output).toBe(0)
    expect(output).toContain('feature: adr--proposed #1 passed')
    expect(output).not.toContain('adr--review')
    expect(project.claude.started('tickets')).toBe(1)
    expect(commitsOnOrigin(project).filter((subject) => subject.startsWith('docs(adr)'))).toEqual([])
  })

  it('waits at adr--review with the Proposed ADR on origin, before tickets runs', async ({ onTestFinished }) => {
    const project = detourProject(onTestFinished)

    await waitingForReview(project)

    expect(onOrigin(project, ADR)).toBe(adr('Proposed'))
    expect(project.claude.started('tickets')).toBe(0)
  })

  it('hands off the text of each Proposed ADR, and of no other', async ({ onTestFinished }) => {
    const project = detourProject(onTestFinished)
    const refunds = 'docs/adr/0002-refund-by-card.md'
    const quoted = adr('Proposed', 'Refund "by card", never `cash` or C:\\cash.')
    project.claude.write('plan', { path: refunds, content: quoted })
    project.claude.write('plan', { path: 'docs/adr/0003-keep-invoices.md', content: adr('Accepted') })

    await waitingForReview(project)

    const handoff = recordFile(project.cwd, 'docs/features/invoices/.pipeline/feature/adr--proposed-1/handoff.json')
    expect(JSON.parse(handoff ?? '{}')).toEqual({ [ADR]: adr('Proposed'), [refunds]: quoted })
  })

  it('accepts the ADR on origin once the gate is approved, before tickets runs', async ({ onTestFinished }) => {
    const project = detourProject(onTestFinished)
    await waitingForReview(project)

    const run = await resumedUntilTickets(project, ['--approve'])

    expect(onOrigin(project, ADR)).toBe(adr('Accepted'))
    expect(commitsOnOrigin(project)[0]).toBe(`docs(adr): accept ${ADR}`)
    await delivered(project, run)
  })

  it('runs plan again with the feedback of each of four change requests, and asks again with its new ADR', async ({
    onTestFinished,
  }) => {
    const project = detourProject(onTestFinished)
    await waitingForReview(project)

    for (const round of [1, 2, 3, 4]) {
      project.claude.write('plan', { path: ADR, content: adr('Proposed', `Pay by card, round ${round}.`) })

      const { status, output } = await project.bernard([
        'resume',
        'invoices',
        '--request-changes',
        `Name the card schemes, round ${round}`,
        '--foreground',
      ])

      expect(status, output).toBe(1)
      expect(output).toContain('upstream  waiting on a human at adr--review')
      expect(onOrigin(project, ADR)).toBe(adr('Proposed', `Pay by card, round ${round}.`))
    }
    expect(project.claude.started('plan')).toBe(5)
    expect(project.claude.feedback('plan')).toEqual(
      [1, 2, 3, 4].map((round) => `Name the card schemes, round ${round}`),
    )
    expect(project.claude.started('tickets')).toBe(0)
  })

  it('goes on to tickets when the plan a change request reruns switches its ADR out of Proposed', async ({
    onTestFinished,
  }) => {
    const project = detourProject(onTestFinished)
    await waitingForReview(project)
    project.claude.write('plan', { path: ADR, content: adr('Accepted') })

    const run = await resumedUntilTickets(project, ['--request-changes', 'No ADR is needed'])

    expect(onOrigin(project, ADR)).toBe(adr('Accepted'))
    await delivered(project, run)
  })

  it('goes on to tickets when the plan a change request reruns removes its ADR, removed on origin too', async ({
    onTestFinished,
  }) => {
    const project = detourProject(onTestFinished)
    await waitingForReview(project)
    project.claude.remove('plan', ADR)

    const run = await resumedUntilTickets(project, ['--request-changes', 'No ADR is needed'])

    expect(onOrigin(project, ADR)).toBeUndefined()
    expect(project.claude.started('plan')).toBe(2)
    await delivered(project, run)
  })

  it('gives tickets the ADR and the plan a human pushed while the gate waited, the ADR accepted', async ({
    onTestFinished,
  }) => {
    const project = detourProject(onTestFinished)
    await waitingForReview(project)
    pushByHand(project, { [ADR]: adr('Proposed', 'Pay by card, reworked by hand.'), [PLAN]: 'The plan, by hand.\n' })

    const run = await resumedUntilTickets(project, ['--approve'])

    expect(inWorkingCopy(project, ADR)).toBe(adr('Accepted', 'Pay by card, reworked by hand.'))
    expect(inWorkingCopy(project, PLAN)).toBe('The plan, by hand.\n')
    expect(onOrigin(project, ADR)).toBe(adr('Accepted', 'Pay by card, reworked by hand.'))
    await delivered(project, run)
  })

  it('accepts nothing and commits nothing once approved when a human already accepted the ADR', async ({
    onTestFinished,
  }) => {
    const project = detourProject(onTestFinished)
    await waitingForReview(project)
    pushByHand(project, { [ADR]: adr('Accepted') })

    const run = await resumedUntilTickets(project, ['--approve'])

    expect(run.output()).toContain('feature: adr--accept #1 passed')
    expect(commitsOnOrigin(project)[0]).toBe('docs: rework the ADR by hand')
    expect(inWorkingCopy(project, ADR)).toBe(adr('Accepted'))
    await delivered(project, run)
  })
})
