import { createServer, type Server } from 'node:http'
import { readEnv } from '@bernard/contracts/env'
import type { Tracker } from '@bernard/contracts/tracker'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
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
