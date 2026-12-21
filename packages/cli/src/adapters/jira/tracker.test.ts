import { createServer, type Server } from 'node:http'
import { readEnv } from '@bernard/contracts/env'
import type { Tracker } from '@bernard/contracts/tracker'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { JIRA_ENV } from './env.ts'
import { createJiraTracker } from './tracker.ts'

describe('the Jira tracker', () => {
  it('refuses a machine without a JIRA_* variable, naming it', () => {
    const env = readEnv(JIRA_ENV, { JIRA_BASE_URL: 'http://127.0.0.1:1', JIRA_EMAIL: 'a@b.c', JIRA_API_TOKEN: 't' })
    expect(() => createJiraTracker(env, { statuses: {} })).toThrow(
      "`adapters.tracker` is Jira: set JIRA_PROJECT in the working copy's environment, or forward them with `--forward <NAME>`",
    )
  })

  it('names every missing variable', () => {
    const env = readEnv(JIRA_ENV, { JIRA_BASE_URL: 'http://127.0.0.1:1' })
    expect(() => createJiraTracker(env, { statuses: {} })).toThrow(
      "`adapters.tracker` is Jira: set JIRA_EMAIL, JIRA_API_TOKEN and JIRA_PROJECT in the working copy's environment, or forward them with `--forward <NAME>`",
    )
  })
})

describe('the Jira tracker keys', () => {
  const env = readEnv(JIRA_ENV, {
    JIRA_BASE_URL: 'http://127.0.0.1:1',
    JIRA_EMAIL: 'a@b.c',
    JIRA_API_TOKEN: 't',
    JIRA_PROJECT: 'DATA',
  })
  const tracker = createJiraTracker(env, { statuses: {} })

  it.each(['DATA-12', 'A_1-7'])('keeps the key %s', (key) => {
    expect(tracker.keyOf(key)).toBe(key)
  })

  it.each(['data-12', 'DATA-0', 'DATA-012', '12', '#12', 'DATA-', 'expense-reports'])('has no key in %s', (value) => {
    expect(tracker.keyOf(value)).toBeUndefined()
  })

  it('names the feature after the key in lowercase', () => {
    expect(tracker.featureOf('DATA-12')).toBe('data-12')
  })
})

describe('the Jira tracker creating and linking', () => {
  type Call = { method: string; path: string; body: unknown }
  let server: Server
  let tracker: Tracker
  let baseUrl = ''
  const jira = (options: Parameters<typeof createJiraTracker>[1]) =>
    createJiraTracker(
      readEnv(JIRA_ENV, {
        JIRA_BASE_URL: baseUrl,
        JIRA_EMAIL: 'dev@acme.test',
        JIRA_API_TOKEN: 'secret',
        JIRA_PROJECT: 'DATA',
      }),
      options,
    )
  const calls: Call[] = []
  let answer: { status: number; body: unknown } = { status: 201, body: { key: 'DATA-20' } }

  beforeAll(async () => {
    server = createServer((request, response) => {
      let body = ''
      request.on('data', (chunk) => {
        body += chunk
      })
      request.on('end', () => {
        calls.push({ method: request.method ?? '', path: request.url ?? '', body: JSON.parse(body) })
        response.writeHead(answer.status, { 'content-type': 'application/json' })
        response.end(JSON.stringify(answer.body))
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    const port = typeof address === 'object' && address !== null ? address.port : 0
    baseUrl = `http://127.0.0.1:${port}`
    tracker = jira({ statuses: { started: 'In Progress' }, create: { issueType: 'Task', linkType: 'Blocks' } })
  })
  afterAll(() => new Promise((resolve) => server.close(resolve)))
  beforeEach(() => {
    calls.length = 0
    answer = { status: 201, body: { key: 'DATA-20' } }
  })

  it('refuses to create an issue without the create setting, and calls nothing', async () => {
    await expect(jira({ statuses: {} }).create({ title: 'Export', markdown: '' })).rejects.toThrow(
      '`adapters.tracker.create` is not set: the Jira tracker cannot create issues',
    )
    expect(calls).toEqual([])
  })

  it('refuses to link issues without the create setting, and calls nothing', async () => {
    await expect(jira({ statuses: {} }).link({ from: 'DATA-1', to: 'DATA-2' })).rejects.toThrow(
      '`adapters.tracker.create` is not set: the Jira tracker cannot link issues',
    )
    expect(calls).toEqual([])
  })

  it('creates an issue under a parent, and returns its key', async () => {
    const key = await tracker.create({ title: 'Export', markdown: '## Goal', parent: 'DATA-12' })
    expect(key).toBe('DATA-20')
    expect(calls).toEqual([
      {
        method: 'POST',
        path: '/rest/api/3/issue',
        body: {
          fields: {
            project: { key: 'DATA' },
            summary: 'Export',
            issuetype: { name: 'Task' },
            description: {
              type: 'doc',
              version: 1,
              content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Goal' }] }],
            },
            parent: { key: 'DATA-12' },
          },
        },
      },
    ])
  })

  it('creates an issue without a parent field when it has none', async () => {
    await tracker.create({ title: 'Export', markdown: '' })
    expect(calls[0]?.body).toEqual({
      fields: {
        project: { key: 'DATA' },
        summary: 'Export',
        issuetype: { name: 'Task' },
        description: { type: 'doc', version: 1, content: [] },
      },
    })
  })

  it('links with the dependency as the inward end, which Jira records as blocking the dependent', async () => {
    await tracker.link({ from: 'DATA-20', to: 'DATA-21' })
    expect(calls).toEqual([
      {
        method: 'POST',
        path: '/rest/api/3/issueLink',
        body: { type: { name: 'Blocks' }, inwardIssue: { key: 'DATA-20' }, outwardIssue: { key: 'DATA-21' } },
      },
    ])
  })

  it('sends the link type its config gives', async () => {
    await jira({ statuses: {}, create: { issueType: 'Task', linkType: 'Depends On' } }).link({
      from: 'DATA-20',
      to: 'DATA-21',
    })
    expect(calls[0]?.body).toMatchObject({ type: { name: 'Depends On' } })
  })

  it('moves nothing and calls nothing for an event it maps to no status', async () => {
    expect(await tracker.move('DATA-12', 'blocked')).toBeUndefined()
    expect(calls).toEqual([])
  })

  it('rejects a create Jira refuses with a 400', async () => {
    answer = { status: 400, body: { errors: { issuetype: 'invalid' } } }
    await expect(
      jira({ statuses: {}, create: { issueType: 'Nope', linkType: 'Blocks' } }).create({
        title: 'Export',
        markdown: '',
      }),
    ).rejects.toThrow('Jira answered 400 to POST /issue: {"errors":{"issuetype":"invalid"}}')
  })

  it('rejects a link Jira refuses with a 400', async () => {
    answer = { status: 400, body: { errorMessages: ['no such link type'] } }
    await expect(
      jira({ statuses: {}, create: { issueType: 'Task', linkType: 'Nope' } }).link({ from: 'DATA-20', to: 'DATA-21' }),
    ).rejects.toThrow('Jira answered 400 to POST /issueLink: {"errorMessages":["no such link type"]}')
  })
})

describe('the Jira tracker listing the open issues', () => {
  type Seeded = { key: string; summary: string; status: string; done?: boolean }
  let seeded: Seeded[] = []
  let calls: { url: string; method: string | undefined; body: Record<string, unknown> }[] = []

  beforeEach(() => {
    seeded = []
    calls = []
    vi.stubGlobal('fetch', async (input: unknown, init: RequestInit) => {
      const body = JSON.parse(String(init.body))
      calls.push({ url: String(input), method: init.method, body })
      const listed = seeded.filter((issue) => !(String(body.jql).includes('statusCategory != Done') && issue.done))
      const start = body.nextPageToken === undefined ? 0 : Number(body.nextPageToken)
      const end = start + Number(body.maxResults)
      return new Response(
        JSON.stringify({
          issues: listed
            .slice(start, end)
            .map(({ key, summary, status }) => ({ key, fields: { summary, status: { name: status } } })),
          ...(end < listed.length ? { nextPageToken: String(end), isLast: false } : { isLast: true }),
        }),
        { status: 200 },
      )
    })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const tracker = () =>
    createJiraTracker(
      readEnv(JIRA_ENV, {
        JIRA_BASE_URL: 'https://acme.atlassian.net/',
        JIRA_EMAIL: 'dev@acme.test',
        JIRA_API_TOKEN: 'secret',
        JIRA_PROJECT: 'DATA',
      }),
      { statuses: { started: 'Nowhere' } },
    )
  const openOnes = (count: number): Seeded[] =>
    Array.from({ length: count }, (_, index) => ({ key: `DATA-${1000 - index}`, summary: 'Task', status: 'To Do' }))

  it('searches the open issues of the project, the last updated first', async () => {
    await tracker().open()
    expect(calls).toEqual([
      {
        url: 'https://acme.atlassian.net/rest/api/3/search/jql',
        method: 'POST',
        body: {
          jql: 'project = "DATA" AND statusCategory != Done ORDER BY updated DESC',
          fields: ['summary', 'status'],
          maxResults: 100,
        },
      },
    ])
  })

  it('lists the open issues with their status name, leaving out the done ones', async () => {
    seeded = [
      { key: 'DATA-14', summary: 'Export invoices', status: 'In Progress' },
      { key: 'DATA-9', summary: 'Old export', status: 'Done', done: true },
      { key: 'DATA-3', summary: 'Import payroll', status: 'To Do' },
    ]
    expect(await tracker().open()).toEqual({
      issues: [
        { key: 'DATA-14', title: 'Export invoices', status: 'In Progress' },
        { key: 'DATA-3', title: 'Import payroll', status: 'To Do' },
      ],
      partial: false,
    })
  })

  it('follows nextPageToken until the last page', async () => {
    seeded = openOnes(250)
    const { issues, partial } = await tracker().open()
    expect(calls.map(({ body }) => body.nextPageToken)).toEqual([undefined, '100', '200'])
    expect(issues).toHaveLength(250)
    expect(issues.at(-1)?.key).toBe('DATA-751')
    expect(partial).toBe(false)
  })

  it('stops at 500 issues and marks the list partial when more are open', async () => {
    seeded = openOnes(501)
    const { issues, partial } = await tracker().open()
    expect(calls).toHaveLength(5)
    expect(issues).toHaveLength(500)
    expect(partial).toBe(true)
  })

  it('lists 500 open issues as a whole list', async () => {
    seeded = openOnes(500)
    expect((await tracker().open()).partial).toBe(false)
  })

  it('lists the issues without reading the workflow the statuses are checked against', async () => {
    seeded = [{ key: 'DATA-14', summary: 'Export', status: 'In Progress' }]
    await tracker().open()
    expect(calls.map(({ url }) => url)).toEqual(['https://acme.atlassian.net/rest/api/3/search/jql'])
  })

  it('rejects a search Jira refuses', async () => {
    vi.stubGlobal('fetch', async () => new Response('{"errorMessages":["no project"]}', { status: 400 }))
    await expect(tracker().open()).rejects.toThrow(
      'Jira answered 400 to POST /search/jql: {"errorMessages":["no project"]}',
    )
  })
})
