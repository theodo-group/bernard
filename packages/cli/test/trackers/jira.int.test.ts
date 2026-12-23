import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { readEnv, variablesOf } from '@bernard/contracts/env'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { JIRA_ENV, type JiraEnv } from '#cli/adapters/jira/env.ts'
import { createJiraTracker } from '#cli/adapters/jira/tracker.ts'
import { ConfigError } from '#cli/config.ts'
import { featureId, resolveFeature } from '#cli/trackers/tracker.ts'

const AUTH = `Basic ${Buffer.from('dev@acme.test:secret').toString('base64')}`
const WORKFLOW = ['To Do', 'In Progress', 'In Review', 'Done']

type Issue = { project: string; summary: string; status: string; description?: unknown; locked?: boolean }
type Exchange = { request: IncomingMessage; response: ServerResponse }

const replier = (response: ServerResponse) => (status: number, body: unknown) => {
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(JSON.stringify(body))
}

function serve({ request, response }: Exchange, { issues, posts }: { issues: Map<string, Issue>; posts: string[] }) {
  const send = replier(response)
  if (request.headers.authorization !== AUTH) {
    return send(401, { errorMessages: ['unauthorized'] })
  }
  const url = new URL(request.url ?? '/', 'http://jira')
  if (url.pathname === '/rest/api/3/project/DATA/statuses') {
    return send(200, [
      { name: 'Task', statuses: WORKFLOW.slice(0, 3).map((name) => ({ name })) },
      { name: 'Bug', statuses: WORKFLOW.slice(1).map((name) => ({ name })) },
    ])
  }
  const [, key = '', transitions] = url.pathname.match(/^\/rest\/api\/3\/issue\/([^/]+)(\/transitions)?$/) ?? []
  const issue = issues.get(key)
  if (issue === undefined) {
    return send(404, { errorMessages: ['Issue does not exist'] })
  }
  if (transitions === undefined) {
    return send(200, {
      key,
      fields: {
        summary: issue.summary,
        description: issue.description ?? null,
        project: { key: issue.project },
        status: { name: issue.status },
      },
    })
  }
  return transition({ request, response }, { key, issue, posts })
}

function transition(
  { request, response }: Exchange,
  { key, issue, posts }: { key: string; issue: Issue; posts: string[] },
) {
  const send = replier(response)
  // Any status leads to any other, but an issue in review cannot go straight back to `To Do`.
  const targets = WORKFLOW.filter(
    (name) => name !== issue.status && !(issue.status === 'In Review' && name === 'To Do'),
  )
  if (request.method === 'GET') {
    return send(200, { transitions: targets.map((name, index) => ({ id: String(index + 1), to: { name } })) })
  }
  if (issue.locked) {
    return send(403, { errorMessages: ['You do not have permission to transition this issue.'] })
  }
  let body = ''
  request.on('data', (chunk) => {
    body += chunk
  })
  request.on('end', () => {
    const id: string = JSON.parse(body).transition.id
    const target = targets[Number(id) - 1]
    if (target === undefined) {
      return send(400, { errorMessages: ['no such transition'] })
    }
    issue.status = target
    posts.push(`${key} → ${target}`)
    response.writeHead(204).end()
  })
}

/** A Jira Cloud project `DATA`, its issues in memory: what the adapter's REST calls see. */
function jira() {
  // A locked issue lists its transitions, but the token may not make them.
  const issues = new Map<string, Issue>([
    [
      'DATA-12',
      {
        project: 'DATA',
        summary: 'Export invoices',
        status: 'To Do',
        description: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'As CSV.' }] }],
        },
      },
    ],
    ['DATA-13', { project: 'DATA', summary: 'Ticket', status: 'To Do' }],
    ['DATA-14', { project: 'DATA', summary: 'Locked ticket', status: 'To Do', locked: true }],
    ['OPS-1', { project: 'OPS', summary: 'Elsewhere', status: 'To Do' }],
  ])
  const posts: string[] = []
  const server = createServer((request, response) => serve({ request, response }, { issues, posts }))
  return { server, issues, posts }
}

let stub: ReturnType<typeof jira>
let env: JiraEnv

beforeAll(async () => {
  stub = jira()
  await new Promise<void>((resolve) => stub.server.listen(0, '127.0.0.1', resolve))
  const address = stub.server.address()
  if (address === null || typeof address === 'string') {
    throw new Error('the stub listens on no port')
  }
  const { port } = address
  env = {
    baseUrl: `http://127.0.0.1:${port}/`,
    email: 'dev@acme.test',
    apiToken: 'secret',
    project: 'DATA',
  }
})
afterAll(() => new Promise<void>((resolve, reject) => stub.server.close((e) => (e ? reject(e) : resolve()))))

const STATUSES = { started: 'In Progress', inReview: 'In Review', done: 'Done', blocked: 'To Do' }

describe('the Jira tracker', () => {
  it.each(Object.values(JIRA_ENV).map(({ name }) => name))('refuses to start without %s, and names it', (name) => {
    const without = readEnv(JIRA_ENV, { ...variablesOf(JIRA_ENV, env), [name]: undefined })
    expect(() => createJiraTracker(without, { statuses: {} })).toThrow(ConfigError)
    expect(() => createJiraTracker(without, { statuses: {} })).toThrow(`\`adapters.tracker\` is Jira: set ${name}`)
  })

  it('names every missing variable at once', () => {
    expect(() => createJiraTracker({ baseUrl: 'http://jira' }, { statuses: {} })).toThrow(
      "`adapters.tracker` is Jira: set JIRA_EMAIL, JIRA_API_TOKEN and JIRA_PROJECT in the working copy's environment, or forward them with `--forward <NAME>`",
    )
  })

  it('names the feature of an issue after its key in lowercase, leaves a feature id as it is, and keeps a key as it is with no tracker', () => {
    const tracker = createJiraTracker(env, { statuses: STATUSES })
    expect(featureId('DATA-12', tracker)).toBe('data-12')
    expect(featureId('expense-reports', tracker)).toBe('expense-reports')
    expect(featureId('DATA-12', undefined)).toBe('DATA-12')
  })

  it('reads an issue: its summary, and its description in Markdown', async () => {
    expect(await createJiraTracker(env, { statuses: STATUSES }).read('DATA-12')).toEqual({
      key: 'DATA-12',
      title: 'Export invoices',
      markdown: 'As CSV.',
    })
  })

  it('starts the feature of an issue from it: named after its key, its summary over its description as input', async () => {
    expect(await resolveFeature('DATA-12', createJiraTracker(env, { statuses: STATUSES }))).toEqual({
      feature: 'data-12',
      trackerKey: 'DATA-12',
      input: '# Export invoices\n\nAs CSV.',
    })
  })

  it('starts a feature named by its id, or with no tracker, from nothing but its id', async () => {
    expect(await resolveFeature('expense-reports', createJiraTracker(env, { statuses: STATUSES }))).toEqual({
      feature: 'expense-reports',
    })
    expect(await resolveFeature('DATA-12', undefined)).toEqual({ feature: 'DATA-12' })
  })

  it.each(['DATA-99', 'OPS-1'])(
    'refuses to start the feature of %s, not an issue of the project, without moving it',
    async (key) => {
      const posted = [...stub.posts]
      const start = resolveFeature(key, createJiraTracker(env, { statuses: STATUSES }))
      await expect(start).rejects.toThrow(ConfigError)
      await expect(start).rejects.toThrow(`the tracker issue ${key} is not an issue of the tracker's project`)
      expect(stub.posts).toEqual(posted)
    },
  )

  it('refuses to start the feature of an issue that cannot be read, naming its key', async () => {
    const down = createJiraTracker({ ...env, baseUrl: 'http://127.0.0.1:1' }, { statuses: STATUSES })
    const start = resolveFeature('DATA-12', down)
    await expect(start).rejects.toThrow(ConfigError)
    await expect(start).rejects.toThrow('the tracker issue DATA-12 cannot be read')
  })

  it('refuses to start the feature of an issue of the project whose fields cannot be read, naming its key', async () => {
    const failing = {
      ...createJiraTracker(env, { statuses: STATUSES }),
      read: () => Promise.reject(new Error('Jira answered 500')),
    }
    const start = resolveFeature('DATA-12', failing)
    await expect(start).rejects.toThrow(ConfigError)
    await expect(start).rejects.toThrow('the tracker issue DATA-12 cannot be read: Error: Jira answered 500')
  })

  it('reads an issue without a description as an empty one', async () => {
    expect((await createJiraTracker(env, { statuses: STATUSES }).read('DATA-13')).markdown).toBe('')
  })

  it('rejects reading an issue that does not exist', async () => {
    await expect(createJiraTracker(env, { statuses: STATUSES }).read('DATA-99')).rejects.toThrow('Jira answered 404')
  })

  it.each([
    ['DATA-13', true],
    ['DATA-99', false],
    ['OPS-1', false],
  ])('tells whether %s is an issue of the project: %s', async (key, exists) => {
    expect(await createJiraTracker(env, { statuses: STATUSES }).exists(key)).toBe(exists)
  })

  it('rejects checking a key when Jira refuses the credentials, rather than calling it unknown', async () => {
    await expect(
      createJiraTracker({ ...env, apiToken: 'wrong' }, { statuses: STATUSES }).exists('DATA-12'),
    ).rejects.toThrow('Jira answered 401')
  })

  it("accepts a map of statuses the project's workflow reaches, across its issue types", async () => {
    await expect(createJiraTracker(env, { statuses: STATUSES }).checkStatuses()).resolves.toBeUndefined()
  })

  it('refuses a map that names an unreachable status, with its event and the statuses the workflow reaches', async () => {
    const tracker = createJiraTracker(env, { statuses: { started: 'In Progress', done: 'Archived' } })
    await expect(tracker.checkStatuses()).rejects.toThrow(ConfigError)
    await expect(tracker.checkStatuses()).rejects.toThrow(
      '`adapters.tracker.statuses` maps statuses that no transition of the project\'s workflow leads to: "Archived" (done). The workflow reaches "To Do", "In Progress", "In Review", "Done"',
    )
  })

  it('refuses to start when the workflow cannot be read, such as with a wrong token', async () => {
    const tracker = createJiraTracker({ ...env, apiToken: 'wrong' }, { statuses: { done: 'Done' } })
    await expect(tracker.checkStatuses()).rejects.toThrow(
      "the tracker's workflow cannot be read: Error: Jira answered 401",
    )
  })

  it('moves an issue by the transition that leads to the status, and does nothing when it is there already', async () => {
    const tracker = createJiraTracker(env, { statuses: STATUSES })
    stub.posts.length = 0
    expect(await tracker.move('DATA-13', 'inReview')).toBe('In Review')
    expect(await tracker.move('DATA-13', 'inReview')).toBe('In Review')
    expect(stub.posts).toEqual(['DATA-13 → In Review'])
    expect(stub.issues.get('DATA-13')?.status).toBe('In Review')
  })

  it('rejects a move Jira refuses, such as a transition the token may not make, naming the call', async () => {
    await expect(createJiraTracker(env, { statuses: STATUSES }).move('DATA-14', 'started')).rejects.toThrow(
      'Jira answered 403 to POST /issue/DATA-14/transitions',
    )
    expect(stub.issues.get('DATA-14')?.status).toBe('To Do')
  })

  it('rejects a move no transition makes, naming the current status', async () => {
    const tracker = createJiraTracker(env, { statuses: STATUSES })
    await tracker.move('DATA-12', 'inReview')
    await expect(tracker.move('DATA-12', 'blocked')).rejects.toThrow(
      'no transition of DATA-12 leads from In Review to To Do',
    )
  })
})
