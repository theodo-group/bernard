import { readEnv } from '@bernard/contracts/env'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { GITHUB_TRACKER_ENV } from '#cli/adapters/github/env.ts'
import { createGithubTracker } from '#cli/adapters/github/tracker.ts'
import { startDemoStub } from '#cli-test/helpers/fakes/demo-stubs.ts'

const TOKEN = 'secret'
const STATUSES = {
  started: { Status: 'Dev team', 'Team progress': 'In progress' },
  done: { Status: 'Done', 'Team progress': 'Done' },
}

const issue = (number: number, extra: Record<string, unknown> = {}) => ({
  number,
  id: 100000 + number,
  title: `Issue ${number}`,
  body: null,
  pullRequest: false,
  ...extra,
})

const stubOf = (state?: unknown) => startDemoStub({ name: 'github', env: { GH_TOKEN: TOKEN }, state })

const trackerOn = (url: string) =>
  createGithubTracker(
    readEnv(GITHUB_TRACKER_ENV, {
      GITHUB_TRACKER_REPO: 'acme/app',
      GITHUB_TRACKER_PROJECT: 'acme/1',
      GH_TOKEN: TOKEN,
      GITHUB_API_URL: url,
    }),
    { statuses: STATUSES },
  )

const graphql = async (url: string, variables: unknown) =>
  (
    await fetch(`${url}/graphql`, {
      method: 'POST',
      headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ query: 'query { repository { issues(states: OPEN) } }', variables }),
    })
  ).json()

describe('the open issues of the GitHub stub of the demo', () => {
  let seeded: Awaited<ReturnType<typeof stubOf>>

  beforeAll(async () => {
    seeded = await stubOf()
  })
  afterAll(() => seeded.stop())

  it('lists the open issues of the seed, the highest number first, with their board fields, without the pull request and the closed issue', async () => {
    expect(await trackerOn(seeded.url).open()).toEqual({
      issues: [
        { key: '#7', title: 'Expense approval', status: 'Dev team · In review' },
        { key: '#6', title: 'Receipt photos', status: 'Todo · Not started' },
        { key: '#5', title: 'Monthly summary' },
        { key: '#4', title: 'Submit an expense' },
        { key: '#3', title: 'Expense storage and rules' },
        { key: '#1', title: 'Expense reports' },
      ],
      partial: false,
    })
  })

  it('answers NOT_FOUND for the issues of another repository', async () => {
    const answer = await graphql(seeded.url, { owner: 'acme', name: 'other', first: 10 })

    expect(answer.data.repository).toBeNull()
    expect(answer.errors[0].type).toBe('NOT_FOUND')
  })

  it.each([0, 101])('refuses a page of %i issues', async (first) => {
    const answer = await graphql(seeded.url, { owner: 'acme', name: 'app', first })

    expect(answer.errors[0].message).toBe('`first` must be between 1 and 100.')
  })

  it('reads every page of a list longer than one page, without the closed issue and the pull request', async () => {
    const many = await stubOf({
      issues: [
        ...Array.from({ length: 230 }, (_, index) => issue(index + 1)),
        issue(231, { closed: true }),
        issue(232, { pullRequest: true }),
      ],
      subIssues: [],
      dependencies: [],
      items: [{ id: 'PVTI_1', issue: 2, fields: { Status: 'Done' }, moves: [] }],
    })
    try {
      const { issues, partial } = await trackerOn(many.url).open()

      expect(issues.map(({ key }) => key)).toEqual(Array.from({ length: 230 }, (_, index) => `#${230 - index}`))
      expect(issues.at(-2)).toEqual({ key: '#2', title: 'Issue 2', status: 'Done' })
      expect(partial).toBe(false)
    } finally {
      many.stop()
    }
  })

  it('stops at 500 issues and marks the list partial when more are open', async () => {
    const more = await stubOf({
      issues: Array.from({ length: 501 }, (_, index) => issue(index + 1)),
      subIssues: [],
      dependencies: [],
      items: [],
    })
    try {
      const { issues, partial } = await trackerOn(more.url).open()

      expect(issues).toHaveLength(500)
      expect([issues[0]?.key, issues.at(-1)?.key]).toEqual(['#501', '#2'])
      expect(partial).toBe(true)
    } finally {
      more.stop()
    }
  })
})
