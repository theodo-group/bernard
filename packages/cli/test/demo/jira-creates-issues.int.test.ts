import { type ChildProcess, spawn } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const PORT = 7192
const GAP_PORT = 7193
const RESTART_PORT = 7194
const base = (port = PORT) => `http://127.0.0.1:${port}/rest/api/3`
const AUTH = `Basic ${Buffer.from('demo@factory-demo.local:secret').toString('base64')}`
const SCRIPT = join(import.meta.dirname, '../../../../demo/scripts/stubs/jira-stub.mjs')

type Issue = {
  key: string
  summary: string
  description?: unknown
  parent?: string
  status: string
  moves: { from: string; to: string }[]
}

const LINK = { type: 'Blocks', from: 'EXP-3', to: 'EXP-4' }

const stubs: ChildProcess[] = []
let dir: string

async function state(port = PORT): Promise<{ issues: Issue[]; links: unknown[] }> {
  return (await fetch(`http://127.0.0.1:${port}/__issues`)).json()
}

async function start(port: number, file: string) {
  stubs.push(
    spawn('node', [SCRIPT], {
      env: {
        // biome-ignore lint/style/noProcessEnv: the stub runs on the machine's PATH
        PATH: process.env.PATH,
        JIRA_EMAIL: 'demo@factory-demo.local',
        JIRA_API_TOKEN: 'secret',
        JIRA_STUB_PORT: String(port),
        JIRA_STUB_STATE: file,
      },
      stdio: 'ignore',
    }),
  )
  for (let attempt = 0; attempt < 50; attempt++) {
    if (
      await state(port).then(
        () => true,
        () => false,
      )
    ) {
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error('the Jira stub did not start')
}

beforeAll(async () => {
  dir = tempFolder('jira-stub-')
  writeFileSync(
    join(dir, 'gap.json'),
    JSON.stringify({
      issues: {
        'EXP-1': { key: 'EXP-1', summary: 'Epic', status: 'To Do', moves: [] },
        'EXP-9': { key: 'EXP-9', summary: 'Far', status: 'To Do', moves: [] },
      },
      links: [],
    }),
  )
  await start(PORT, join(dir, 'issues.json'))
  await start(GAP_PORT, join(dir, 'gap.json'))
})

afterAll(() => {
  for (const stub of stubs) {
    stub.kill()
  }
  rmSync(dir, { recursive: true, force: true })
})

const post = (path: string, { body, auth = AUTH, port = PORT }: { body: unknown; auth?: string; port?: number }) =>
  fetch(`${base(port)}${path}`, {
    method: 'POST',
    headers: { authorization: auth, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

const fields = (override: Record<string, unknown> = {}) => ({
  fields: {
    project: { key: 'EXP' },
    summary: 'A ticket',
    issuetype: { name: 'Task' },
    parent: { key: 'EXP-1' },
    ...override,
  },
})

describe('the Jira stub of the demo', () => {
  it('seeds EXP-1 to EXP-7 in their statuses, with no link', async () => {
    const seeded = await state()

    expect(seeded.issues.map((issue) => [issue.key, issue.status])).toEqual([
      ['EXP-1', 'To Do'],
      ['EXP-2', 'To Do'],
      ['EXP-3', 'To Do'],
      ['EXP-4', 'To Do'],
      ['EXP-5', 'In Progress'],
      ['EXP-6', 'In Review'],
      ['EXP-7', 'Done'],
    ])
    expect(seeded.links).toEqual([])
  })

  it('refuses a wrong project with an error on the project only', async () => {
    const response = await post('/issue', { body: fields({ project: { key: 'OTHER' } }) })

    expect(response.status).toBe(400)
    expect(Object.keys((await response.json()).errors)).toEqual(['project'])
    expect((await state()).issues).toHaveLength(7)
  })

  it('refuses a wrong issue type with an error on the issue type only', async () => {
    const response = await post('/issue', { body: fields({ issuetype: { name: 'Epic' } }) })

    expect(response.status).toBe(400)
    expect(Object.keys((await response.json()).errors)).toEqual(['issuetype'])
    expect((await state()).issues).toHaveLength(7)
  })

  it('refuses an unknown parent with an error on the parent only', async () => {
    const response = await post('/issue', { body: fields({ parent: { key: 'EXP-99' } }) })

    expect(response.status).toBe(400)
    expect(Object.keys((await response.json()).errors)).toEqual(['parent'])
    expect((await state()).issues).toHaveLength(7)
  })

  it('refuses a create with a wrong token', async () => {
    const response = await post('/issue', { body: fields(), auth: 'Basic nope' })

    expect(response.status).toBe(401)
    expect((await state()).issues).toHaveLength(7)
  })

  it('creates issues under their parent, EXP-8 first, then EXP-9', async () => {
    const description = {
      type: 'doc',
      version: 1,
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Body' }] }],
    }
    const first = await post('/issue', { body: fields({ summary: 'First', description }) })
    const second = await post('/issue', { body: fields({ summary: 'Second' }) })

    expect(first.status).toBe(201)
    expect(await first.json()).toMatchObject({ key: 'EXP-8' })
    expect(await second.json()).toMatchObject({ key: 'EXP-9' })
    expect((await state()).issues.slice(7)).toMatchObject([
      { key: 'EXP-8', summary: 'First', description, parent: 'EXP-1', status: 'To Do' },
      { key: 'EXP-9', summary: 'Second', parent: 'EXP-1', status: 'To Do' },
    ])
  })

  it('creates an issue without a parent', async () => {
    const { parent: _parent, ...noParent } = fields().fields
    const response = await post('/issue', { body: { fields: noParent } })
    const created = (await state()).issues.find((issue) => issue.summary === 'A ticket')

    expect(response.status).toBe(201)
    expect(created).toMatchObject({ key: (await response.json()).key, status: 'To Do' })
    expect(created?.parent).toBeUndefined()
  })

  it('allocates the key after the highest one, not after the count', async () => {
    const response = await post('/issue', { body: fields(), port: GAP_PORT })

    expect(await response.json()).toMatchObject({ key: 'EXP-10' })
    expect((await state(GAP_PORT)).issues).toHaveLength(3)
  })

  it('stores a link between two issues', async () => {
    const linked = await post('/issueLink', {
      body: { type: { name: 'Blocks' }, inwardIssue: { key: 'EXP-3' }, outwardIssue: { key: 'EXP-4' } },
    })

    expect(linked.status).toBe(201)
    expect((await state()).links).toEqual([LINK])
  })

  it.each([
    [
      'an unknown outward issue',
      { type: { name: 'Blocks' }, inwardIssue: { key: 'EXP-3' }, outwardIssue: { key: 'EXP-99' } },
    ],
    [
      'an unknown inward issue',
      { type: { name: 'Blocks' }, inwardIssue: { key: 'EXP-99' }, outwardIssue: { key: 'EXP-4' } },
    ],
    ['no link type', { inwardIssue: { key: 'EXP-3' }, outwardIssue: { key: 'EXP-4' } }],
  ])('refuses a link with %s and stores nothing', async (_title, body) => {
    const response = await post('/issueLink', { body })

    expect(response.status).toBe(404)
    expect((await state()).links).toEqual([LINK])
  })

  it('moves an issue through a transition and keeps the move and the links after a restart', async () => {
    const listed = await (await fetch(`${base()}/issue/EXP-2/transitions`, { headers: { authorization: AUTH } })).json()
    const id = listed.transitions.find((transition: { name: string }) => transition.name === 'In Progress').id

    const moved = await post('/issue/EXP-2/transitions', { body: { transition: { id } } })

    expect(moved.status).toBe(204)
    expect((await state()).issues.find((issue) => issue.key === 'EXP-2')).toMatchObject({
      status: 'In Progress',
      moves: [{ from: 'To Do', to: 'In Progress' }],
    })

    await start(RESTART_PORT, join(dir, 'issues.json'))
    const restarted = await state(RESTART_PORT)

    expect(restarted.issues.find((issue) => issue.key === 'EXP-2')).toMatchObject({
      status: 'In Progress',
      moves: [{ from: 'To Do', to: 'In Progress' }],
    })
    expect(restarted.links).toEqual([LINK])
  })

  it('refuses a transition id the issue cannot take', async () => {
    const response = await post('/issue/EXP-3/transitions', { body: { transition: { id: '999' } } })

    expect(response.status).toBe(400)
    expect((await state()).issues.find((issue) => issue.key === 'EXP-3')).toMatchObject({ status: 'To Do', moves: [] })
  })
})
