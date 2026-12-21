import { createServer, type Server } from 'node:http'
import { readEnv } from '@bernard/contracts/env'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { ConfigError } from '#cli/config.ts'
import { GITHUB_TRACKER_ENV } from './env.ts'
import { createGithubTracker } from './tracker.ts'

const TOKEN = 'secret'
const STARTED_FIELDS = { Status: 'Dev team', 'Team progress': 'In progress' }

const github = (vars: Record<string, string>, options: Partial<Parameters<typeof createGithubTracker>[1]> = {}) =>
  createGithubTracker(readEnv(GITHUB_TRACKER_ENV, vars), { statuses: {}, ...options })

describe('the GitHub tracker environment', () => {
  const full = { GITHUB_TRACKER_REPO: 'acme/app', GITHUB_TRACKER_PROJECT: 'acme/1', GH_TOKEN: 't' }

  it.each([
    ['GITHUB_TRACKER_REPO', 'GITHUB_TRACKER_REPO'],
    ['GITHUB_TRACKER_PROJECT', 'GITHUB_TRACKER_PROJECT'],
    ['GH_TOKEN', 'GH_TOKEN (or sign in with gh auth login)'],
  ])('refuses a machine without %s, naming it', (name, named) => {
    const vars = Object.fromEntries(Object.entries(full).filter(([variable]) => variable !== name))
    expect(() => github(vars)).toThrow(
      `\`adapters.tracker\` is GitHub: set ${named} in the working copy's environment, or forward them with \`--forward <NAME>\``,
    )
  })

  it('names every missing variable', () => {
    expect(() => github({})).toThrow(
      'set GITHUB_TRACKER_REPO, GITHUB_TRACKER_PROJECT and GH_TOKEN (or sign in with gh auth login) in',
    )
  })

  it.each(['acme', 'acme/', '/app', 'acme/app/x'])('refuses the malformed repository %s', (repo) => {
    expect(() => github({ ...full, GITHUB_TRACKER_REPO: repo })).toThrow(ConfigError)
    expect(() => github({ ...full, GITHUB_TRACKER_REPO: repo })).toThrow('GITHUB_TRACKER_REPO')
  })

  it.each(['acme', 'acme/x', 'acme/0', '1'])('refuses the malformed project %s', (project) => {
    expect(() => github({ ...full, GITHUB_TRACKER_PROJECT: project })).toThrow(ConfigError)
    expect(() => github({ ...full, GITHUB_TRACKER_PROJECT: project })).toThrow('GITHUB_TRACKER_PROJECT')
  })
})

describe('the GitHub tracker keys', () => {
  const tracker = github({ GITHUB_TRACKER_REPO: 'acme/app', GITHUB_TRACKER_PROJECT: 'acme/1', GH_TOKEN: 't' })

  it.each([
    ['331', '#331'],
    ['#331', '#331'],
  ])('reads %s as %s', (value, key) => {
    expect(tracker.keyOf(value)).toBe(key)
  })

  it.each(['abc', '0', 'PRO-1', '#', '#0', '03', ''])('has no key in %s', (value) => {
    expect(tracker.keyOf(value)).toBeUndefined()
  })

  it('names the feature after the issue number', () => {
    expect(tracker.featureOf('#331')).toBe('issue-331')
  })
})

describe('the GitHub tracker on the endpoints', () => {
  type Call = { url: string; authorization: string | undefined; version: string | undefined }
  let server: Server
  type Answer = { status: number; body: unknown }
  const Stop: Answer = { status: 200, body: { data: { organization: null }, errors: [{ message: 'stop' }] } }
  let calls: Call[] = []
  let answer = Stop
  let base = ''

  beforeAll(async () => {
    server = createServer((request, response) => {
      calls.push({
        url: request.url ?? '',
        authorization: request.headers.authorization,
        version: String(request.headers['x-github-api-version']),
      })
      response.writeHead(answer.status, { 'content-type': 'application/json' })
      response.end(JSON.stringify(answer.body))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    base = `http://127.0.0.1:${typeof address === 'object' && address !== null ? address.port : 0}`
  })
  afterAll(() => {
    server.close()
  })
  beforeEach(() => {
    calls = []
    answer = Stop
  })

  const env = (apiUrl: string | undefined) => ({
    GITHUB_TRACKER_REPO: 'acme/app',
    GITHUB_TRACKER_PROJECT: 'acme/1',
    GH_TOKEN: TOKEN,
    ...(apiUrl !== undefined && { GITHUB_API_URL: apiUrl }),
  })

  it('posts GraphQL to the API URL plus /graphql, with the bearer token and the API version', async () => {
    await github(env(`${base}/`), { statuses: { started: STARTED_FIELDS } })
      .checkStatuses()
      .catch(() => undefined)
    expect(calls[0]).toEqual({ url: '/graphql', authorization: `Bearer ${TOKEN}`, version: '2022-11-28' })
  })

  it('posts GraphQL to /api/graphql for an Enterprise URL ending in /api/v3', async () => {
    await github(env(`${base}/api/v3`), { statuses: { started: STARTED_FIELDS } })
      .checkStatuses()
      .catch(() => undefined)
    expect(calls[0]?.url).toBe('/api/graphql')
  })

  it('calls nothing for an event it maps to nothing', async () => {
    expect(await github(env(base), { statuses: { started: STARTED_FIELDS } }).move('#3', 'done')).toBeUndefined()
    expect(calls).toEqual([])
  })

  it('reads the board again after a failed read', async () => {
    const tracker = github(env(base), { statuses: { started: { Status: 'Done' } } })
    answer = { status: 500, body: {} }
    await expect(tracker.checkStatuses()).rejects.toThrow("the tracker's project board cannot be read")
    answer = {
      status: 200,
      body: {
        data: {
          organization: {
            projectV2: {
              id: 'P',
              fields: { nodes: [{ id: 'F', name: 'Status', options: [{ id: 'O', name: 'Done' }] }] },
            },
          },
        },
      },
    }
    await expect(tracker.checkStatuses()).resolves.toBeUndefined()
  })

  describe('an issue GitHub answers from another repository, after a transfer', () => {
    const transferred = {
      status: 200,
      body: { number: 5, title: 'Moved', body: '', repository_url: 'https://api.github.com/repos/other/app' },
    }

    it('is not found', async () => {
      answer = transferred
      expect(await github(env(base)).exists('#5')).toBe(false)
    })

    it('is not read', async () => {
      answer = transferred
      await expect(github(env(base)).read('#5')).rejects.toThrow('the issue #5 is not an issue of acme/app')
    })
  })

  it('finds and reads an issue whose repository GitHub answers in another case', async () => {
    answer = {
      status: 200,
      body: { number: 5, title: 'Cased', body: 'b', repository_url: 'https://api.github.com/repos/Acme/App' },
    }
    expect(await github(env(base)).exists('#5')).toBe(true)
    expect(await github(env(base)).read('#5')).toEqual({ key: '#5', title: 'Cased', markdown: 'b' })
  })

  it('defaults the API URL to https://api.github.com', async () => {
    const requested: string[] = []
    const real = globalThis.fetch
    globalThis.fetch = async (input) => {
      requested.push(String(input))
      return new Response('{}', { status: 404 })
    }
    try {
      await github(env(undefined)).exists('#1')
    } finally {
      globalThis.fetch = real
    }
    expect(requested).toEqual(['https://api.github.com/repos/acme/app/issues/1'])
  })
})
