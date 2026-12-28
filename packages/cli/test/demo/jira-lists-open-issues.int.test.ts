import { readEnv } from '@bernard/contracts/env'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { JIRA_ENV } from '#cli/adapters/jira/env.ts'
import { createJiraTracker } from '#cli/adapters/jira/tracker.ts'
import { startDemoStub } from '#cli-test/helpers/fakes/demo-stubs.ts'

const EMAIL = 'demo@factory-demo.local'
const TOKEN = 'secret'
const AUTH = `Basic ${Buffer.from(`${EMAIL}:${TOKEN}`).toString('base64')}`

const stubOf = (state?: unknown) =>
  startDemoStub({
    name: 'jira',
    env: { JIRA_EMAIL: EMAIL, JIRA_API_TOKEN: TOKEN },
    state,
  })

const trackerOn = (url: string) =>
  createJiraTracker(
    readEnv(JIRA_ENV, { JIRA_BASE_URL: url, JIRA_EMAIL: EMAIL, JIRA_API_TOKEN: TOKEN, JIRA_PROJECT: 'EXP' }),
    { statuses: {} },
  )

const search = (url: string, body: unknown) =>
  fetch(`${url}/rest/api/3/search/jql`, {
    method: 'POST',
    headers: { authorization: AUTH, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

const issuesOf = (count: number, status: (number: number) => string) =>
  Object.fromEntries(
    Array.from({ length: count }, (_, index) => {
      const key = `EXP-${index + 1}`
      return [key, { key, summary: `Issue ${index + 1}`, status: status(index + 1), moves: [] }]
    }),
  )

describe('the open issues of the Jira stub of the demo', () => {
  let seeded: Awaited<ReturnType<typeof stubOf>>

  beforeAll(async () => {
    seeded = await stubOf()
  })
  afterAll(() => seeded.stop())

  it('lists the issues of the seed not done, the highest key first, with their status', async () => {
    expect(await trackerOn(seeded.url).open()).toEqual({
      issues: [
        { key: 'EXP-6', title: 'Expense approval', status: 'In Review' },
        { key: 'EXP-5', title: 'Receipt photos', status: 'In Progress' },
        { key: 'EXP-4', title: 'Monthly summary', status: 'To Do' },
        { key: 'EXP-3', title: 'Submit an expense', status: 'To Do' },
        { key: 'EXP-2', title: 'Expense storage and rules', status: 'To Do' },
        { key: 'EXP-1', title: 'Expense reports', status: 'To Do' },
      ],
      partial: false,
    })
  })

  it('keeps the done issues for a JQL that does not leave them out', async () => {
    const answer = await (await search(seeded.url, { jql: 'project = EXP', maxResults: 1 })).json()

    expect(answer).toEqual({
      issues: [{ key: 'EXP-7', fields: { summary: 'Expense categories', status: { name: 'Done' } } }],
      isLast: false,
      nextPageToken: '1',
    })
  })

  it('refuses a JQL on another project with 400', async () => {
    expect((await search(seeded.url, { jql: 'project = "OTHER" AND statusCategory != Done' })).status).toBe(400)
  })

  it('reads every page of a list longer than one page, without the done issues', async () => {
    const many = await stubOf({
      issues: issuesOf(232, (number) => (number % 116 === 0 ? 'Done' : 'In Progress')),
      links: [],
    })
    try {
      const { issues, partial } = await trackerOn(many.url).open()

      expect(issues.map(({ key }) => key)).toEqual(
        Array.from({ length: 232 }, (_, index) => `EXP-${232 - index}`).filter(
          (key) => !['EXP-116', 'EXP-232'].includes(key),
        ),
      )
      expect(issues[0]).toEqual({ key: 'EXP-231', title: 'Issue 231', status: 'In Progress' })
      expect(partial).toBe(false)
    } finally {
      many.stop()
    }
  })

  it('stops at 500 issues and marks the list partial when more are not done', async () => {
    const more = await stubOf({ issues: issuesOf(501, () => 'To Do'), links: [] })
    try {
      const { issues, partial } = await trackerOn(more.url).open()

      expect(issues).toHaveLength(500)
      expect([issues[0]?.key, issues.at(-1)?.key]).toEqual(['EXP-501', 'EXP-2'])
      expect(partial).toBe(true)
    } finally {
      more.stop()
    }
  })
})
