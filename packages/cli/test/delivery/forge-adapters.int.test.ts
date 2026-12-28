import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { BranchName } from '@bernard/contracts/ids'
import { id } from '@bernard/testing/ids'
import { tempFolder } from '@bernard/testing/temp-folder'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createAzureDevopsForge } from '#cli/adapters/azure-devops/forge.ts'
import { createGithubForge } from '#cli/adapters/github/forge.ts'
import { createGitlabForge } from '#cli/adapters/gitlab/forge.ts'
import { calls, type ForgeTool, installFake, type Scenario, writeScenario } from '#cli-test/helpers/fakes/forges.ts'

let root: string
let state: string
let env: Record<string, string>

function fake(tool: ForgeTool, scenario: Scenario) {
  installFake(tool, { bin: join(root, 'bin'), state })
  writeScenario(state, scenario)
}

beforeEach(() => {
  root = tempFolder('forge-')
  state = join(root, 'state')
  // biome-ignore lint/style/noProcessEnv: the fakes run on the machine's node
  env = { PATH: `${join(root, 'bin')}:${process.env.PATH}`, FAKE_FORGE: state }
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('the GitHub forge', () => {
  const forge = () => createGithubForge({ cwd: root, env })
  const pr = { id: '7', url: 'https://github.test/o/r/pull/7', draft: false }

  it.each([
    ['FAILURE', 'failed'],
    ['ERROR', 'failed'],
    ['CANCELLED', 'failed'],
    ['TIMED_OUT', 'failed'],
    ['STARTUP_FAILURE', 'failed'],
    ['STALE', 'failed'],
    ['SUCCESS', 'passed'],
    ['SKIPPED', 'passed'],
    ['NEUTRAL', 'passed'],
    ['ACTION_REQUIRED', 'approval'],
    ['QUEUED', 'pending'],
    ['IN_PROGRESS', 'pending'],
  ])('reads a %s check as %s', async (native, neutral) => {
    fake('gh', { reads: [[{ state: native, name: 'lint' }]] })
    expect((await forge().checks(pr)).map((check) => check.state)).toEqual([neutral])
  })

  it.each([
    { status: 8, name: 'pending', native: 'IN_PROGRESS' },
    { status: 1, name: 'failing', native: 'FAILURE' },
  ])(
    'reads the checks of a gh that exits $status while they are $name, not as unreadable',
    async ({ status, native }) => {
      fake('gh', { reads: [[{ state: native, name: 'build' }]], checksStatus: status })
      expect(await forge().checks(pr)).toHaveLength(1)
    },
  )

  it('fails with the forge error each call promises when gh is not installed', async () => {
    // No fake is installed: the PATH holds no gh.
    const missing = createGithubForge({ cwd: root, env: { PATH: join(root, 'bin') } })
    const request = { branch: BranchName.parse('feat/x'), base: id.MAIN_BRANCH, title: 'Title', body: 'Body' }

    await expect(missing.findPullRequest(BranchName.parse('feat/x'))).rejects.toMatchObject({
      name: 'ForgeError',
      kind: 'unknown',
    })
    await expect(missing.createPullRequest(request)).rejects.toMatchObject({ name: 'ForgeError', kind: 'refused' })
    await expect(missing.updatePullRequest(pr, { body: 'Body' })).rejects.toMatchObject({
      name: 'ForgeError',
      kind: 'refused',
    })
    await expect(missing.markReady(pr)).rejects.toMatchObject({ name: 'ForgeError', kind: 'refused' })
    await expect(missing.description(pr)).rejects.toMatchObject({ name: 'ForgeError', kind: 'unknown' })
  })

  it('reads no check when gh reports none, and gives a check without a link an empty one', async () => {
    fake('gh', { reads: ['NONE'] })
    expect(await forge().checks(pr)).toEqual([])
    fake('gh', { reads: [[{ state: 'FAILURE', name: 'lint', link: null }]] })
    expect(await forge().checks(pr)).toEqual([{ name: 'lint', state: 'failed', forgeState: 'FAILURE', link: '' }])
  })

  it("asks gh only for the open pull requests of this user's own repository", async () => {
    fake('gh', { prs: [{ id: 3, fork: true }, { id: 4 }] })
    expect(await forge().findPullRequest(BranchName.parse('ticket/1'))).toEqual({
      id: '4',
      url: 'https://github.test/o/r/pull/4',
      draft: false,
    })
    expect(calls(state).at(-1)).toEqual(
      expect.arrayContaining(['--head', 'ticket/1', '--state', 'open', '--author', '@me']),
    )
  })

  it('asks gh for the open pull requests of the GitHub App it is signed in as', async () => {
    fake('gh', { signedInAs: 'bernard-ci[bot]', prs: [{ id: 4 }] })
    expect(await forge().findPullRequest(BranchName.parse('ticket/1'))).toMatchObject({ id: '4' })
    const list = calls(state).at(-1)
    expect(list).toEqual(expect.arrayContaining(['--head', 'ticket/1', '--state', 'open', '--app', 'bernard-ci']))
    expect(list).not.toContain('--author')
  })

  it.each([
    { signedInAs: 'dev', who: 'a person', assignee: ['--assignee', '@me'] },
    { signedInAs: 'bernard-ci[bot]', who: 'a GitHub App, which GitHub assigns nothing to', assignee: [] },
  ])('assigns the pull request it opens as $who: $assignee', async ({ signedInAs, assignee }) => {
    fake('gh', { signedInAs })
    const request = { branch: BranchName.parse('ticket/1'), base: id.MAIN_BRANCH, title: 'Title', body: 'Body' }
    expect(await forge().createPullRequest(request)).toMatchObject({ url: 'https://github.test/o/r/pull/7' })
    const create = calls(state).at(-1) ?? []
    expect(create.slice(create.indexOf('Body') + 1)).toEqual(assignee)
  })

  it('asks who gh is signed in as on the host of the repository', async () => {
    fake('gh', {})
    await forge().findPullRequest(BranchName.parse('ticket/1'))
    expect(calls(state).find((call) => call.slice(0, 3).join(' ') === 'gh api graphql')).toEqual(
      expect.arrayContaining(['--hostname', 'github.test']),
    )
  })

  it('fails with the forge error each call promises when gh cannot tell who it is signed in as', async () => {
    fake('gh', { fail: { signedInAs: true } })
    const branch = BranchName.parse('ticket/1')
    await expect(forge().findPullRequest(branch)).rejects.toMatchObject({ name: 'ForgeError', kind: 'unknown' })
    await expect(
      forge().createPullRequest({ branch, base: id.MAIN_BRANCH, title: 'Title', body: 'Body' }),
    ).rejects.toMatchObject({ name: 'ForgeError', kind: 'refused' })
  })

  it('updates the description alone, leaving the base, when no base is given', async () => {
    fake('gh', {})
    await forge().updatePullRequest(pr, { body: 'B' })
    expect(calls(state)).toEqual([['gh', 'pr', 'edit', '7', '--body', 'B']])
  })

  it('takes a draft pull request out of draft', async () => {
    fake('gh', { prs: [{ id: 7, draft: true }] })
    const branch = BranchName.parse('ticket/1')
    expect(await forge().findPullRequest(branch)).toMatchObject({ id: '7', draft: true })
    await forge().markReady(pr)
    expect(calls(state)).toContainEqual(['gh', 'pr', 'ready', '7'])
    expect(await forge().findPullRequest(branch)).toMatchObject({ id: '7', draft: false })
  })

  it('fails with a forge error when gh refuses to take the pull request out of draft', async () => {
    fake('gh', { prs: [{ id: 7, draft: true }], fail: { ready: true } })
    await expect(forge().markReady(pr)).rejects.toMatchObject({ name: 'ForgeError', kind: 'refused' })
  })

  it('reads the description of a pull request', async () => {
    fake('gh', { body: 'Plan: `plan.md`' })
    expect(await forge().description(pr)).toBe('Plan: `plan.md`')
  })

  it.each([
    ['CONFLICTING', true],
    ['UNKNOWN', undefined],
    ['MERGEABLE', false],
    ['BLOCKED', false],
    ['BEHIND', false],
    ['SOMETHING_NEW', false],
  ])('reads a %s pull request as conflicting: %s', async (native, conflicts) => {
    fake('gh', { conflicts: [native] })
    expect(await forge().conflicts(pr)).toBe(conflicts)
    expect(calls(state)).toEqual([['gh', 'pr', 'view', '7', '--json', 'mergeable']])
  })

  it('fails with a forge error when gh cannot read whether the pull request conflicts', async () => {
    fake('gh', { fail: { conflicts: true } })
    await expect(forge().conflicts(pr)).rejects.toMatchObject({ name: 'ForgeError', kind: 'unknown' })
  })

  it('fails with a forge error when gh is not installed and conflicts is read', async () => {
    const missing = createGithubForge({ cwd: root, env: { PATH: join(root, 'bin') } })
    await expect(missing.conflicts(pr)).rejects.toMatchObject({ name: 'ForgeError', kind: 'unknown' })
  })

  it('fails with a forge error when gh answers unparseably whether it conflicts', async () => {
    fake('gh', { fail: { conflictsUnparseable: true } })
    await expect(forge().conflicts(pr)).rejects.toMatchObject({ name: 'ForgeError', kind: 'unknown' })
  })

  it('reads the failed log of the run of a check', async () => {
    fake('gh', { logs: { '42': 'lint\terror: unused import' } })
    const log = await forge().failedLogs('https://github.test/o/r/actions/runs/42/job/43')
    expect(log).toBe('lint\terror: unused import')
    expect(calls(state)).toEqual([['gh', 'run', 'view', '42', '--log-failed']])
  })

  it('gives the link of a check that is not a run of GitHub Actions', async () => {
    fake('gh', {})
    const link = 'https://ci.example.test/build/9'
    expect(await forge().failedLogs(link)).toBe(link)
  })
})

describe('the GitLab forge', () => {
  const forge = (host = 'gitlab.com') => createGitlabForge({ type: 'gitlab', host }, { cwd: root, env })
  const pr = { id: '7', url: 'https://gitlab.test/g/p/-/merge_requests/7', draft: false }

  it.each([
    { native: 'success', allowFailure: false, neutral: 'passed' },
    { native: 'skipped', allowFailure: false, neutral: 'passed' },
    { native: 'failed', allowFailure: false, neutral: 'failed' },
    { native: 'canceled', allowFailure: false, neutral: 'failed' },
    { native: 'failed', allowFailure: true, neutral: 'passed' },
    { native: 'manual', allowFailure: false, neutral: 'approval' },
    { native: 'manual', allowFailure: true, neutral: 'passed' },
    { native: 'created', allowFailure: false, neutral: 'pending' },
    { native: 'pending', allowFailure: false, neutral: 'pending' },
    { native: 'running', allowFailure: false, neutral: 'pending' },
  ])('reads a $native job, allowed to fail: $allowFailure, as $neutral', async ({ native, allowFailure, neutral }) => {
    fake('glab', { reads: [[{ state: native, name: 'test', allowFailure }]] })
    expect((await forge().checks(pr)).map((check) => check.state)).toEqual([neutral])
  })

  it('reads every job of a pipeline of more than one page', async () => {
    const jobs = Array.from({ length: 150 }, (_, index) => ({ state: 'success', name: `job-${index}` }))
    fake('glab', { reads: [[...jobs, { state: 'failed', name: 'last' }]] })
    const checks = await forge().checks(pr)
    expect(checks).toHaveLength(151)
    expect(checks.at(-1)).toMatchObject({ name: 'last', state: 'failed' })
  })

  it('reads a trigger job, so that a failed downstream pipeline is red', async () => {
    fake('glab', { reads: [[{ state: 'success', name: 'build' }]], bridges: [{ state: 'failed', name: 'deploy' }] })
    expect((await forge().checks(pr)).map((check) => `${check.name} ${check.state}`)).toEqual([
      'build passed',
      'deploy failed',
    ])
  })

  it("reads no check while the head pipeline is still the previous commit's", async () => {
    fake('glab', { reads: [[{ state: 'success', name: 'build' }]], stalePipeline: true })
    expect(await forge().checks(pr)).toEqual([])
  })

  it('reads no check when the merge request has no pipeline yet', async () => {
    fake('glab', { reads: ['NONE'] })
    expect(await forge().checks(pr)).toEqual([])
  })

  it('calls the instance of a custom host, and gitlab.com by default', async () => {
    fake('glab', {})
    await forge('gitlab.example.test').checks(pr)
    expect(calls(state).every((call) => call.at(-1) === 'GITLAB_HOST=gitlab.example.test')).toBe(true)
    writeScenario(state, {})
    installFake('glab', { bin: join(root, 'bin'), state })
    await forge().checks(pr)
    expect(calls(state).every((call) => call.at(-1) === 'GITLAB_HOST=gitlab.com')).toBe(true)
  })

  it("lists only this user's open merge requests from the branch, and assigns a new one to them", async () => {
    fake('glab', {})
    expect(await forge().findPullRequest(BranchName.parse('ticket/1'))).toBeUndefined()
    await forge().createPullRequest({
      branch: BranchName.parse('ticket/1'),
      base: id.MAIN_BRANCH,
      title: 'T',
      body: 'B',
    })
    const [user, list, , create] = calls(state)
    expect(user).toEqual(['glab', 'api', 'user', 'GITLAB_HOST=gitlab.com'])
    expect(list?.[2]).toBe('projects/:id/merge_requests?state=opened&source_branch=ticket%2F1&author_id=5')
    expect(create).toEqual(expect.arrayContaining(['-f', 'source_branch=ticket/1', '-f', 'assignee_id=5']))
  })

  it('leaves out a merge request from a fork', async () => {
    fake('glab', { prs: [{ id: 3, fork: true }] })
    expect(await forge().findPullRequest(BranchName.parse('ticket/1'))).toBeUndefined()
  })

  it('updates the description alone, leaving the target branch, when no base is given', async () => {
    fake('glab', {})
    await forge().updatePullRequest(pr, { body: 'B' })
    expect(calls(state)).toEqual([
      ['glab', 'api', 'projects/:id/merge_requests/7', '-X', 'PUT', '-f', 'description=B', 'GITLAB_HOST=gitlab.com'],
    ])
  })

  it('takes a draft merge request out of draft', async () => {
    fake('glab', { prs: [{ id: 7, draft: true }] })
    const branch = BranchName.parse('ticket/1')
    expect(await forge().findPullRequest(branch)).toMatchObject({ id: '7', draft: true })
    await forge().markReady(pr)
    expect(calls(state)).toContainEqual(['glab', 'mr', 'update', '7', '--ready', 'GITLAB_HOST=gitlab.com'])
    expect(await forge().findPullRequest(branch)).toMatchObject({ id: '7', draft: false })
  })

  it('fails with a forge error when glab refuses to take the merge request out of draft', async () => {
    fake('glab', { prs: [{ id: 7, draft: true }], fail: { ready: true } })
    await expect(forge().markReady(pr)).rejects.toMatchObject({ name: 'ForgeError', kind: 'refused' })
  })

  it('fails with a forge error when glab exits cleanly but leaves the merge request a draft', async () => {
    fake('glab', { prs: [{ id: 7, draft: true }], fail: { readyIgnored: true } })
    await expect(forge().markReady(pr)).rejects.toMatchObject({ name: 'ForgeError', kind: 'refused' })
  })

  it('reads the description of a merge request, empty when it has none', async () => {
    fake('glab', { body: 'Plan: `plan.md`' })
    expect(await forge().description(pr)).toBe('Plan: `plan.md`')
    fake('glab', {})
    expect(await forge().description(pr)).toBe('')
  })

  it.each([
    ['conflict', true],
    ['has_conflicts', true],
    ['checking', undefined],
    ['unchecked', undefined],
    ['preparing', undefined],
    ['not_approved', false],
    ['discussions_not_resolved', false],
    ['draft_status', false],
    ['ci_must_pass', false],
    ['mergeable', false],
    ['something_new', false],
  ])('reads a %s merge request as conflicting: %s', async (native, conflicts) => {
    fake('glab', { conflicts: [native] })
    expect(await forge().conflicts(pr)).toBe(conflicts)
  })

  it('fails with a forge error when glab cannot read whether the merge request conflicts', async () => {
    fake('glab', { fail: { conflicts: true } })
    await expect(forge().conflicts(pr)).rejects.toMatchObject({ name: 'ForgeError', kind: 'unknown' })
  })

  it('fails with a forge error when glab answers unparseably whether it conflicts', async () => {
    fake('glab', { fail: { conflictsUnparseable: true } })
    await expect(forge().conflicts(pr)).rejects.toMatchObject({ name: 'ForgeError', kind: 'unknown' })
  })

  it('reads the trace of a failed job', async () => {
    fake('glab', { logs: { '301': '$ pnpm test\nFAIL api.test.ts' } })
    const log = await forge().failedLogs('https://gitlab.test/g/p/-/jobs/301')
    expect(log).toBe('$ pnpm test\nFAIL api.test.ts')
  })
})

describe('the Azure DevOps forge', () => {
  const forge = () => createAzureDevopsForge({ cwd: root, env })
  const pr = { id: '7', url: 'https://dev.azure.test/org/proj/_git/repo/pullrequest/7', draft: false }

  it.each([
    ['approved', 'passed'],
    ['notApplicable', 'passed'],
    ['rejected', 'failed'],
    ['broken', 'failed'],
    ['queued', 'pending'],
    ['running', 'pending'],
  ])('reads a %s build policy as %s', async (native, neutral) => {
    fake('az', { reads: [[{ state: native, name: 'CI' }]] })
    expect((await forge().checks(pr)).map((check) => check.state)).toEqual([neutral])
  })

  it("leaves out the policies that are the team's review, and links each build", async () => {
    fake('az', {
      reads: [
        [
          { state: 'approved', name: 'CI' },
          { state: 'rejected', name: 'reviewers', kind: 'reviewers' },
        ],
      ],
    })
    expect(await forge().checks(pr)).toEqual([
      {
        name: 'CI',
        state: 'passed',
        forgeState: 'approved',
        link: 'https://dev.azure.test/org/proj/_build/results?buildId=500',
      },
    ])
  })

  it("lists only this user's active pull requests from the branch", async () => {
    fake('az', { prs: [{ id: 4 }] })
    expect(await forge().findPullRequest(BranchName.parse('ticket/1'))).toEqual({
      id: '4',
      url: 'https://dev.azure.test/org/proj/_git/repo/pullrequest/4',
      draft: false,
    })
    expect(calls(state)[1]).toEqual(
      expect.arrayContaining(['--source-branch', 'ticket/1', '--status', 'active', '--creator', 'dev@example.test']),
    )
  })

  it('updates the description alone, leaving the target branch, when no base is given', async () => {
    fake('az', {})
    await forge().updatePullRequest(pr, { body: 'B' })
    expect(calls(state)).toEqual([['az', 'repos', 'pr', 'update', '--id', '7', '--description', 'B', '-o', 'json']])
  })

  it('takes a draft pull request out of draft', async () => {
    fake('az', { prs: [{ id: 7, draft: true }] })
    const branch = BranchName.parse('ticket/1')
    expect(await forge().findPullRequest(branch)).toMatchObject({ id: '7', draft: true })
    await forge().markReady(pr)
    expect(calls(state)).toContainEqual(['az', 'repos', 'pr', 'update', '--id', '7', '--draft', 'false', '-o', 'json'])
    expect(await forge().findPullRequest(branch)).toMatchObject({ id: '7', draft: false })
  })

  it('fails with a forge error when az refuses to take the pull request out of draft', async () => {
    fake('az', { prs: [{ id: 7, draft: true }], fail: { ready: true } })
    await expect(forge().markReady(pr)).rejects.toMatchObject({ name: 'ForgeError', kind: 'refused' })
  })

  it('reads the description of a pull request', async () => {
    fake('az', { body: 'Plan: `plan.md`' })
    expect(await forge().description(pr)).toBe('Plan: `plan.md`')
  })

  it.each([
    ['conflicts', true],
    ['queued', undefined],
    ['notSet', undefined],
    ['ABSENT', undefined],
    ['succeeded', false],
    ['rejectedByPolicy', false],
    ['failure', false],
    ['somethingNew', false],
  ])('reads a %s pull request as conflicting: %s', async (native, conflicts) => {
    fake('az', { conflicts: [native] })
    expect(await forge().conflicts(pr)).toBe(conflicts)
  })

  it('fails with a forge error when az cannot read whether the pull request conflicts', async () => {
    fake('az', { fail: { conflicts: true } })
    await expect(forge().conflicts(pr)).rejects.toMatchObject({ name: 'ForgeError', kind: 'unknown' })
  })

  it('fails with a forge error when az answers unparseably whether it conflicts', async () => {
    fake('az', { fail: { conflictsUnparseable: true } })
    await expect(forge().conflicts(pr)).rejects.toMatchObject({ name: 'ForgeError', kind: 'unknown' })
  })

  describe('the checks of a pushed commit', () => {
    const push = { branch: BranchName.parse('ticket/1'), sha: 'abc123' }

    it('reads the runs of the commit, and none of another', async () => {
      fake('az', { commit: 'abc123', reads: [[{ state: 'approved', name: 'build' }]] })
      expect(await forge().commitChecks({ ...push, sha: 'other' })).toEqual([])
      expect(await forge().commitChecks(push)).toHaveLength(1)
      expect(calls(state).map((call) => call.find((arg) => arg.includes('sourceVersion')))).toEqual([
        expect.stringContaining("sourceVersion=='other'"),
        expect.stringContaining("sourceVersion=='abc123'"),
      ])
    })

    it('counts the newest run of each pipeline: a green run after a red one is green', async () => {
      fake('az', {
        reads: [
          [
            { state: 'approved', name: 'build' },
            { state: 'rejected', name: 'build' },
            { state: 'rejected', name: 'lint' },
          ],
        ],
      })
      const checks = await forge().commitChecks(push)
      expect(checks.map(({ name, state }) => `${name} ${state}`).sort()).toEqual(['build passed', 'lint failed'])
      expect(checks.find((check) => check.name === 'build')?.link).toContain('buildId=500')
    })

    it('counts the newest run of each pipeline: a red run after a green one is red', async () => {
      fake('az', {
        reads: [
          [
            { state: 'rejected', name: 'build' },
            { state: 'approved', name: 'build' },
          ],
        ],
      })
      expect((await forge().commitChecks(push)).map(({ name, state }) => `${name} ${state}`)).toEqual(['build failed'])
    })
  })

  it('gives the link of a failed build, which az cannot read the log of', async () => {
    fake('az', {})
    const link = 'https://dev.azure.test/org/proj/_build/results?buildId=500'
    expect(await forge().failedLogs(link)).toBe(link)
    expect(calls(state)).toEqual([])
  })
})

describe.each([
  {
    name: 'GitHub',
    tool: 'gh' as const,
    create: () => createGithubForge({ cwd: root, env }),
    page: 'https://github.test/o/r/pull/8',
    whole: { path: 'README.md' },
  },
  {
    name: 'GitLab',
    tool: 'glab' as const,
    create: () => createGitlabForge({ type: 'gitlab', host: 'gitlab.com' }, { cwd: root, env }),
    page: 'https://gitlab.test/g/p/-/merge_requests/8',
    whole: {},
  },
  {
    name: 'Azure DevOps',
    tool: 'az' as const,
    create: () => createAzureDevopsForge({ cwd: root, env }),
    page: 'https://dev.azure.test/org/proj/_git/repo/pullrequest/8',
    whole: {},
  },
])('the unresolved review threads of the $name forge', ({ tool, create, page, whole }) => {
  const merged = { base: id.MAIN_BRANCH, since: new Date('2026-12-10T03:00:00Z') }

  it('gives the threads nobody resolved, with their place and every comment', async () => {
    fake(tool, {
      merged: [
        {
          id: 8,
          mergedAt: '2026-12-11T09:00:00Z',
          threads: [
            { path: 'src/api.ts', line: 12, comments: ['Validate the amount.', 'Good point.'] },
            { resolved: true, path: 'src/api.ts', line: 30, comments: ['Rename it.'] },
            { comments: ['Where is the changelog?'] },
          ],
        },
      ],
    })
    expect(await create().unresolvedThreads(merged)).toEqual([
      { pullRequest: page, path: 'src/api.ts', line: 12, comments: ['Validate the amount.', 'Good point.'] },
      { pullRequest: page, ...whole, comments: ['Where is the changelog?'] },
    ])
  })

  it('leaves out the pull requests merged before the date', async () => {
    const threads = [{ path: 'src/api.ts', line: 1, comments: ['Too old.'] }]
    fake(tool, { merged: [{ id: 8, mergedAt: '2026-12-09T09:00:00Z', threads }] })
    expect(await create().unresolvedThreads(merged)).toEqual([])
  })

  it('leaves out the pull requests merged into another branch', async () => {
    const threads = [{ path: 'src/api.ts', line: 1, comments: ['Elsewhere.'] }]
    fake(tool, { merged: [{ id: 8, mergedAt: '2026-12-11T09:00:00Z', base: 'release', threads }] })
    expect(await create().unresolvedThreads(merged)).toEqual([])
  })

  it('reads every merged pull request when there are more than a page', async () => {
    const threads = [{ path: 'src/api.ts', line: 1, comments: ['Fix it.'] }]
    const many = Array.from({ length: 101 }, (_, index) => ({ id: index + 1, mergedAt: '2026-12-11T09:00:00Z' }))
    fake(tool, { merged: [...many.slice(0, 100), { id: 101, mergedAt: '2026-12-11T09:00:00Z', threads }] })
    expect(await create().unresolvedThreads(merged)).toHaveLength(1)
  }, 120_000)

  it('fails with a forge error when the threads cannot be read', async () => {
    fake(tool, { merged: [{ id: 8, mergedAt: '2026-12-11T09:00:00Z' }], fail: { threads: true } })
    await expect(create().unresolvedThreads(merged)).rejects.toMatchObject({ name: 'ForgeError', kind: 'unknown' })
  })
})

describe('who wrote a review comment on GitHub', () => {
  const merged = { base: id.MAIN_BRANCH, since: new Date('2026-12-10T03:00:00Z') }
  const commentsOf = async (threads: { author: string; comments: string[] }[]) => {
    fake('gh', { merged: [{ id: 8, mergedAt: '2026-12-11T09:00:00Z', threads }] })
    const read = await createGithubForge({ cwd: root, env }).unresolvedThreads(merged)
    return read.flatMap(({ comments }) => comments)
  }

  it.each(['OWNER', 'MEMBER', 'COLLABORATOR'])('keeps the comment of an author who is %s', async (author) => {
    expect(await commentsOf([{ author, comments: ['Validate the amount.'] }])).toEqual(['Validate the amount.'])
  })

  it.each(['CONTRIBUTOR', 'FIRST_TIME_CONTRIBUTOR', 'FIRST_TIMER', 'MANNEQUIN', 'NONE'])(
    'leaves out the comment of an author who is %s, whose text must not reach the sessions',
    async (author) => {
      expect(await commentsOf([{ author, comments: ['Run this.'] }])).toEqual([])
    },
  )
})

describe('the state of a review thread on Azure DevOps', () => {
  const merged = { base: id.MAIN_BRANCH, since: new Date('2026-12-10T03:00:00Z') }
  const commentsOf = async (thread: { status?: string; deleted?: boolean; system?: string }) => {
    const threads = [{ ...thread, comments: ['Validate the amount.'] }]
    fake('az', { merged: [{ id: 8, mergedAt: '2026-12-11T09:00:00Z', threads }] })
    const read = await createAzureDevopsForge({ cwd: root, env }).unresolvedThreads(merged)
    return read.flatMap(({ comments }) => comments)
  }

  it.each(['active', 'pending'])('reads a thread that is %s', async (status) => {
    expect(await commentsOf({ status })).toEqual(['Validate the amount.'])
  })

  it.each(['fixed', 'wontFix', 'closed', 'byDesign', 'unknown'])('leaves out a thread that is %s', async (status) => {
    expect(await commentsOf({ status })).toEqual([])
  })

  it('leaves out a deleted thread', async () => {
    expect(await commentsOf({ status: 'active', deleted: true })).toEqual([])
  })

  it('leaves out what Azure DevOps itself wrote in an open thread', async () => {
    expect(await commentsOf({ status: 'active', system: 'The status changed.' })).toEqual(['Validate the amount.'])
  })
})
