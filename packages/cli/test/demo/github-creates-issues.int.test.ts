import { type ChildProcess, spawn } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const PORT = 7292
const GAP_PORT = 7293
const RESTART_PORT = 7294
const BROKEN_PORT = 7295
const TOKEN = 'secret'
const SCRIPT = join(import.meta.dirname, '../../../../demo/scripts/stubs/github-stub.mjs')

type Item = {
  id: string
  issue: number
  fields: Record<string, string>
  moves: { field: string; from: string | null; to: string }[]
}
type State = {
  issues: {
    number: number
    id: number
    title: string
    body: string | null
    type?: string
    closed?: boolean
    pullRequest: boolean
  }[]
  subIssues: { parent: number; child: number }[]
  dependencies: { blocker: number; blocked: number }[]
  items: Item[]
}

const stubs: ChildProcess[] = []
let dir: string

async function state(port = PORT): Promise<State> {
  return (await fetch(`http://127.0.0.1:${port}/__issues`)).json()
}

const itemsOf = async (issue: number) => (await state()).items.filter((item) => item.issue === issue)
const itemIssues = async () => (await state()).items.map((item) => item.issue)

async function start(port: number, file: string) {
  const child = spawn('node', [SCRIPT], {
    env: {
      // biome-ignore lint/style/noProcessEnv: the stub runs on the machine's PATH
      PATH: process.env.PATH,
      GH_TOKEN: TOKEN,
      GITHUB_STUB_PORT: String(port),
      GITHUB_STUB_STATE: file,
    },
    stdio: 'ignore',
  })
  stubs.push(child)
  let exited = false
  child.once('exit', () => {
    exited = true
  })
  for (let attempt = 0; attempt < 50; attempt++) {
    if (
      await state(port).then(
        () => true,
        () => false,
      )
    ) {
      return
    }
    if (exited) {
      throw new Error('the GitHub stub exited before it answered')
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error('the GitHub stub did not start')
}

beforeAll(async () => {
  dir = tempFolder('github-stub-')
  await start(PORT, join(dir, 'issues.json'))
})

afterAll(() => {
  for (const stub of stubs) {
    stub.kill()
  }
  rmSync(dir, { recursive: true, force: true })
})

const call = (
  path: string,
  { body, token = TOKEN, port = PORT }: { body?: unknown; token?: string; port?: number } = {},
) =>
  fetch(`http://127.0.0.1:${port}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body === undefined ? null : JSON.stringify(body),
  })

const rest = (path: string, options?: Parameters<typeof call>[1]) => call(`/repos/acme/app/issues${path}`, options)
const graphql = async (query: string, variables: unknown) =>
  (await call('/graphql', { body: { query, variables } })).json()

const BOARD_QUERY = (kind: string) => `query { ${kind}(login: $login) { projectV2(number: $number) { id fields } } }`
const ITEMS_QUERY = 'query { repository { issue { projectItems } } }'
const ADD = 'mutation { addProjectV2ItemById }'
const SET = 'mutation { updateProjectV2ItemFieldValue }'

type Board = {
  id: string
  fields: { nodes: { id: string; name: string; options?: { id: string; name: string }[] }[] }
}

async function board(): Promise<Board> {
  const answer = await graphql(BOARD_QUERY('organization'), { login: 'acme', number: 1 })
  return answer.data.organization.projectV2
}

async function move({ issue, field, option }: { issue: number; field: string; option: string }) {
  const { id: projectId, fields } = await board()
  const target = fields.nodes.find((candidate) => candidate.name === field)
  const added = await graphql(ADD, { input: { projectId, contentId: `I_${issue}` } })
  return graphql(SET, {
    input: {
      projectId,
      itemId: added.data.addProjectV2ItemById.item.id,
      fieldId: target?.id,
      value: { singleSelectOptionId: target?.options?.find((candidate) => candidate.name === option)?.id },
    },
  })
}

describe('the GitHub stub of the demo', () => {
  it('seeds issue 1, a pull request, five open issues, two of them on the board, and a closed one, with no relation', async () => {
    const seeded = await state()

    expect(seeded.issues.map(({ number, pullRequest, closed }) => [number, pullRequest, closed ?? false])).toEqual([
      [1, false, false],
      [2, true, false],
      [3, false, false],
      [4, false, false],
      [5, false, false],
      [6, false, false],
      [7, false, false],
      [8, false, true],
    ])
    expect(seeded.items).toEqual([
      { id: 'PVTI_1', issue: 6, fields: { Status: 'Todo', 'Team progress': 'Not started' }, moves: [] },
      { id: 'PVTI_2', issue: 7, fields: { Status: 'Dev team', 'Team progress': 'In review' }, moves: [] },
    ])
    expect([seeded.subIssues, seeded.dependencies]).toEqual([[], []])
  })

  it('answers a closed issue as closed and an open one as open', async () => {
    expect([(await (await rest('/8')).json()).state, (await (await rest('/7')).json()).state]).toEqual([
      'closed',
      'open',
    ])
  })

  it('answers an issue with its REST id, and a pull request with a pull_request member', async () => {
    const issue = await (await rest('/1')).json()
    const pullRequest = await (await rest('/2')).json()

    expect(issue).toMatchObject({ number: 1, id: 100001, node_id: 'I_1', title: 'Expense reports' })
    expect(issue.pull_request).toBeUndefined()
    expect(pullRequest).toMatchObject({ number: 2, pull_request: {} })
  })

  it('answers 404 for an unknown issue number', async () => {
    expect((await rest('/99')).status).toBe(404)
  })

  it.each([
    ['a wrong token on a read', () => rest('/1', { token: 'nope' })],
    [
      'a wrong token on GraphQL',
      () => call('/graphql', { body: { query: BOARD_QUERY('organization') }, token: 'nope' }),
    ],
  ])('refuses %s with 401', async (_title, request) => {
    expect((await request()).status).toBe(401)
  })

  it('refuses a wrong token on a create with 401, and creates nothing', async () => {
    expect((await rest('', { body: { title: 'A', type: 'Task' }, token: 'nope' })).status).toBe(401)
    expect((await state()).issues).toHaveLength(8)
  })

  it.each([
    { title: 'read', request: () => call('/repos/acme/other/issues/1') },
    { title: 'create', request: () => call('/repos/acme/other/issues', { body: { title: 'A', type: 'Task' } }) },
  ])('refuses a $title on a wrong repo with 404', async ({ request }) => {
    expect((await request()).status).toBe(404)
    expect((await state()).issues).toHaveLength(8)
  })

  it('refuses a type other than Task, and creates nothing', async () => {
    const response = await rest('', { body: { title: 'A', body: 'B', type: 'Bug' } })

    expect(response.status).toBe(422)
    expect((await state()).issues).toHaveLength(8)
  })

  it('refuses a create with no type, and creates nothing', async () => {
    expect((await rest('', { body: { title: 'A' } })).status).toBe(422)
    expect((await state()).issues).toHaveLength(8)
  })

  it('refuses a body that is not JSON with 400, and keeps serving', async () => {
    const response = await fetch(`http://127.0.0.1:${PORT}/repos/acme/app/issues`, {
      method: 'POST',
      headers: { authorization: `Bearer ${TOKEN}` },
      body: 'not json',
    })

    expect(response.status).toBe(400)
    expect((await state()).issues).toHaveLength(8)
  })

  it('refuses a PATCH on an issue with 405', async () => {
    const response = await fetch(`http://127.0.0.1:${PORT}/repos/acme/app/issues/1`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${TOKEN}` },
    })

    expect(response.status).toBe(405)
  })

  it('exits with 2 when GH_TOKEN is unset', async () => {
    // biome-ignore lint/style/noProcessEnv: the stub runs on the machine's PATH
    const child = spawn('node', [SCRIPT], { env: { PATH: process.env.PATH }, stdio: 'ignore' })

    const code = await new Promise((resolve) => child.on('exit', resolve))

    expect(code).toBe(2)
  })

  it('refuses a state file that is not JSON instead of reseeding it', async () => {
    const file = join(dir, 'broken.json')
    writeFileSync(file, '{"issues": [')
    const child = spawn('node', [SCRIPT], {
      // biome-ignore lint/style/noProcessEnv: the stub runs on the machine's PATH
      env: { PATH: process.env.PATH, GH_TOKEN: TOKEN, GITHUB_STUB_PORT: String(BROKEN_PORT), GITHUB_STUB_STATE: file },
      stdio: 'ignore',
    })

    const code = await new Promise((resolve) => child.on('exit', resolve))

    expect(code).not.toBe(0)
    expect(readFileSync(file, 'utf8')).toBe('{"issues": [')
  })

  it('creates issues with increasing numbers, 9 first, then 10, with their type, off the board', async () => {
    const first = await rest('', { body: { title: 'First', body: 'Body', type: 'Task' } })
    const second = await rest('', { body: { title: 'Second', type: 'Task' } })

    expect(first.status).toBe(201)
    expect(await first.json()).toMatchObject({ number: 9, id: 100009 })
    expect(await second.json()).toMatchObject({ number: 10 })
    const after = await state()
    expect(after.issues.slice(8)).toMatchObject([
      { number: 9, title: 'First', body: 'Body', type: 'Task', pullRequest: false },
      { number: 10, title: 'Second', body: null, type: 'Task' },
    ])
    expect(after.items.map((item) => item.issue)).toEqual([6, 7])
  })

  it('allocates the number after the highest one, not after the count', async () => {
    const file = join(dir, 'gap.json')
    writeFileSync(
      file,
      JSON.stringify({
        issues: [
          { number: 1, id: 100001, title: 'Epic', body: null, pullRequest: false },
          { number: 9, id: 100009, title: 'Far', body: null, pullRequest: false },
        ],
        subIssues: [],
        dependencies: [],
        items: [],
      }),
    )
    await start(GAP_PORT, file)

    const response = await rest('', { body: { title: 'A', type: 'Task' }, port: GAP_PORT })

    expect(await response.json()).toMatchObject({ number: 10 })
  })

  it('stores a sub-issue call, the issue in the path being the parent and the REST id the child', async () => {
    const response = await rest('/1/sub_issues', { body: { sub_issue_id: 100009 } })

    expect(response.status).toBe(201)
    expect((await state()).subIssues).toEqual([{ parent: 1, child: 9 }])
  })

  it('stores a blocked-by call, the issue in the path being blocked and the REST id the blocker', async () => {
    const response = await rest('/4/dependencies/blocked_by', { body: { issue_id: 100003 } })

    expect(response.status).toBe(201)
    expect((await state()).dependencies).toEqual([{ blocker: 3, blocked: 4 }])
  })

  it.each([
    { title: 'a sub-issue of an unknown id', path: '/1/sub_issues', body: { sub_issue_id: 3 } },
    { title: 'a blocker of an unknown id', path: '/4/dependencies/blocked_by', body: { issue_id: 3 } },
    { title: 'a sub-issue of an unknown parent', path: '/99/sub_issues', body: { sub_issue_id: 100009 } },
  ])('refuses $title with 404 and stores nothing', async ({ path, body }) => {
    const response = await rest(path, { body })
    const stored = await state()

    expect(response.status).toBe(404)
    expect([stored.subIssues, stored.dependencies]).toEqual([[{ parent: 1, child: 9 }], [{ blocker: 3, blocked: 4 }]])
  })

  it('reads the board of an organization and of a user, with option ids and a text field', async () => {
    const organization = await board()
    const user = await graphql(BOARD_QUERY('user'), { login: 'octocat', number: 1 })

    expect(
      organization.fields.nodes.map(({ name, options }) => [name, options?.map(({ id, name }) => [id, name])]),
    ).toEqual([
      [
        'Status',
        [
          ['PVTSSF_status:todo', 'Todo'],
          ['PVTSSF_status:dev-team', 'Dev team'],
          ['PVTSSF_status:done', 'Done'],
        ],
      ],
      [
        'Team progress',
        [
          ['PVTSSF_progress:not-started', 'Not started'],
          ['PVTSSF_progress:in-progress', 'In progress'],
          ['PVTSSF_progress:in-review', 'In review'],
          ['PVTSSF_progress:done', 'Done'],
        ],
      ],
      ['Notes', undefined],
    ])
    expect(user.data.user.projectV2.id).toBe(organization.id)
  })

  it.each([
    { title: 'an organization named as a user', kind: 'user', login: 'acme' },
    { title: 'a user named as an organization', kind: 'organization', login: 'octocat' },
  ])('answers NOT_FOUND for $title', async ({ kind, login }) => {
    const answer = await graphql(BOARD_QUERY(kind), { login, number: 1 })

    expect(answer.data[kind]).toBeNull()
    expect(answer.errors[0].type).toBe('NOT_FOUND')
  })

  it('answers NOT_FOUND for an unknown project number', async () => {
    const answer = await graphql(BOARD_QUERY('organization'), { login: 'acme', number: 9 })

    expect(answer.data.organization.projectV2).toBeNull()
    expect(answer.errors[0].type).toBe('NOT_FOUND')
  })

  it('shows no project item for an issue off the board', async () => {
    const answer = await graphql(ITEMS_QUERY, { owner: 'acme', name: 'app', number: 3 })

    expect(answer.data.repository.issue.projectItems.nodes).toEqual([])
  })

  it.each([
    { title: 'an unknown issue', name: 'app', number: 99 },
    { title: 'an unknown repository', name: 'other', number: 3 },
  ])('answers NOT_FOUND for the project items of $title', async ({ name, number }) => {
    const answer = await graphql(ITEMS_QUERY, { owner: 'acme', name, number })

    expect(answer.data.repository).toBeNull()
    expect(answer.errors[0].type).toBe('NOT_FOUND')
  })

  it('answers an error for a query the stub does not know', async () => {
    const answer = await graphql('query { viewer { login } }', {})

    expect(answer.errors[0].message).toBe('The stub does not know this query.')
  })

  it('refuses an item of an unknown content', async () => {
    const { id: projectId } = await board()
    const unknown = await graphql(ADD, { input: { projectId, contentId: 'I_99' } })

    expect(unknown.errors[0].type).toBe('NOT_FOUND')
    expect(await itemIssues()).toEqual([6, 7])
  })

  it('refuses an item added to another project, and adds nothing', async () => {
    const refused = await graphql(ADD, { input: { projectId: 'PVT_9', contentId: 'I_3' } })

    expect(refused.errors[0].type).toBe('NOT_FOUND')
    expect(await itemIssues()).toEqual([6, 7])
  })

  it('refuses a move in another project, and moves nothing', async () => {
    const { id: projectId } = await board()
    const added = await graphql(ADD, { input: { projectId, contentId: 'I_3' } })
    const refused = await graphql(SET, {
      input: {
        projectId: 'PVT_9',
        itemId: added.data.addProjectV2ItemById.item.id,
        fieldId: 'PVTSSF_status',
        value: { singleSelectOptionId: 'PVTSSF_status:done' },
      },
    })

    expect(refused.errors[0].type).toBe('NOT_FOUND')
    expect(await itemsOf(3)).toMatchObject([{ issue: 3, fields: {}, moves: [] }])
  })

  it('refuses an option the field lacks, and moves nothing', async () => {
    const { id: projectId } = await board()
    const added = await graphql(ADD, { input: { projectId, contentId: 'I_3' } })
    const refused = await graphql(SET, {
      input: {
        projectId,
        itemId: added.data.addProjectV2ItemById.item.id,
        fieldId: 'PVTSSF_status',
        value: { singleSelectOptionId: 'PVTSSF_status:nope' },
      },
    })

    expect(refused.errors[0].type).toBe('NOT_FOUND')
    expect(await itemsOf(3)).toMatchObject([{ issue: 3, fields: {}, moves: [] }])
  })

  it('adds an issue once, and answers its item in projectItems', async () => {
    const { id: projectId } = await board()
    const first = await graphql(ADD, { input: { projectId, contentId: 'I_3' } })
    const again = await graphql(ADD, { input: { projectId, contentId: 'I_3' } })
    const answer = await graphql(ITEMS_QUERY, { owner: 'acme', name: 'app', number: 3 })

    expect(again.data.addProjectV2ItemById.item.id).toBe(first.data.addProjectV2ItemById.item.id)
    expect(await itemsOf(3)).toHaveLength(1)
    expect(answer.data.repository.issue.projectItems.nodes).toMatchObject([
      { id: again.data.addProjectV2ItemById.item.id, project: { id: projectId } },
    ])
  })

  it('moves an item field by field, and keeps its history', async () => {
    await move({ issue: 3, field: 'Status', option: 'Dev team' })
    await move({ issue: 3, field: 'Team progress', option: 'In progress' })
    await move({ issue: 3, field: 'Status', option: 'Done' })
    const expected = {
      issue: 3,
      fields: { Status: 'Done', 'Team progress': 'In progress' },
      moves: [
        { field: 'Status', from: null, to: 'Dev team' },
        { field: 'Team progress', from: null, to: 'In progress' },
        { field: 'Status', from: 'Dev team', to: 'Done' },
      ],
    }

    expect(await itemsOf(3)).toMatchObject([expected])
    const answer = await graphql(ITEMS_QUERY, { owner: 'acme', name: 'app', number: 3 })
    expect(answer.data.repository.issue.projectItems.nodes[0].fieldValues.nodes).toMatchObject([
      { name: 'Done', field: { name: 'Status' } },
      { name: 'In progress', field: { name: 'Team progress' } },
    ])
  })

  it('keeps the items, sub-issues and dependencies after a restart', async () => {
    const before = await state()
    await start(RESTART_PORT, join(dir, 'issues.json'))
    const restarted = await state(RESTART_PORT)

    expect(restarted.items).toEqual(before.items)
    expect(restarted.items).toHaveLength(3)
    expect(restarted.subIssues).toEqual([{ parent: 1, child: 9 }])
    expect(restarted.dependencies).toEqual([{ blocker: 3, blocked: 4 }])
  })

  it('has the documented shape on GET /__issues', async () => {
    const shown = await state()

    expect(Object.keys(shown)).toEqual(['issues', 'subIssues', 'dependencies', 'items'])
    expect(Object.keys(shown.issues[0] ?? {})).toEqual(['number', 'id', 'title', 'body', 'pullRequest'])
    expect(Object.keys(shown.issues[7] ?? {})).toEqual(['number', 'id', 'title', 'body', 'closed', 'pullRequest'])
    expect(Object.keys(shown.issues[8] ?? {})).toEqual(['number', 'id', 'title', 'body', 'type', 'pullRequest'])
    const moved = shown.items.find((item) => item.issue === 3)
    expect(Object.keys(moved ?? {})).toEqual(['id', 'issue', 'fields', 'moves'])
    expect(Object.keys(moved?.moves[0] ?? {})).toEqual(['at', 'field', 'from', 'to'])
  })

  it('serves GET /__issues without a token', async () => {
    expect((await fetch(`http://127.0.0.1:${PORT}/__issues`)).status).toBe(200)
  })
})
