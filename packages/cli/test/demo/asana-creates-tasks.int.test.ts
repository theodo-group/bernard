import { type ChildProcess, spawn, spawnSync } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const PORT = 7392
const GAP_PORT = 7393
const RESTART_PORT = 7394
const OUTSIDE_PORT = 7395
const CORRUPT_PORT = 7396
const TOKEN = 'secret'
const PROJECT = '1200000000000001'
const TAG = '1200000000000031'
const SECTION = { todo: '1200000000000011', inProgress: '1200000000000012', review: '1200000000000013' }
const STAGE = { field: '1200000000000021', waitingForPo: '1200000000000024' }
const SCRIPT = join(import.meta.dirname, '../../../../demo/scripts/stubs/asana-stub.mjs')

type Task = {
  gid: string
  name: string
  html_notes: string
  inProject: boolean
  section: string | null
  fields: Record<string, string>
  completed: boolean
  parent?: string
  tags: string[]
  moves: { field: string; from: unknown; to: unknown }[]
}
type State = { tasks: Task[]; dependencies: { blocker: string; blocked: string }[] }

const DEPENDENCY = { blocker: '1200000000000103', blocked: '1200000000000104' }

const stubs: ChildProcess[] = []
let dir: string

async function state(port = PORT): Promise<State> {
  return (await fetch(`http://127.0.0.1:${port}/__tasks`)).json()
}

const taskOf = async (gid: string, port = PORT) => (await state(port)).tasks.find((task) => task.gid === gid)

async function start(port: number, file: string) {
  const child = spawn('node', [SCRIPT], {
    env: {
      // biome-ignore lint/style/noProcessEnv: the stub runs on the machine's PATH
      PATH: process.env.PATH,
      ASANA_TOKEN: TOKEN,
      ASANA_STUB_PORT: String(port),
      ASANA_STUB_STATE: file,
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
      throw new Error('the Asana stub exited before it answered')
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error('the Asana stub did not start')
}

beforeAll(async () => {
  dir = tempFolder('asana-stub-')
  const task = (gid: string) => ({
    gid,
    name: `Task ${gid}`,
    html_notes: '',
    inProject: true,
    section: 'To do',
    fields: {},
    completed: false,
    tags: [],
    moves: [],
  })
  writeFileSync(
    join(dir, 'gap.json'),
    JSON.stringify({ tasks: [task('1200000000000101'), task('1200000000000109')], dependencies: [] }),
  )
  await start(PORT, join(dir, 'tasks.json'))
  await start(GAP_PORT, join(dir, 'gap.json'))
  writeFileSync(
    join(dir, 'outside.json'),
    JSON.stringify({ tasks: [{ ...task('1200000000000109'), inProject: false, section: null }], dependencies: [] }),
  )
  await start(OUTSIDE_PORT, join(dir, 'outside.json'))
})

afterAll(() => {
  for (const stub of stubs) {
    stub.kill()
  }
  rmSync(dir, { recursive: true, force: true })
})

const call = (
  path: string,
  {
    method = 'POST',
    data,
    token = TOKEN,
    port = PORT,
  }: { method?: string; data?: unknown; token?: string; port?: number } = {},
) =>
  fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: data === undefined ? null : JSON.stringify({ data }),
  })

const newTask = (override: Record<string, unknown> = {}) => ({
  name: 'A ticket',
  html_notes: '<body>Body</body>',
  projects: [PROJECT],
  ...override,
})

describe('the Asana stub of the demo', () => {
  it('seeds the feature task, six tasks of the project in their sections and one of another project, with no dependency', async () => {
    const seeded = await state()

    expect(seeded.tasks.map(({ gid, inProject, section, completed }) => [gid, inProject, section, completed])).toEqual([
      ['1200000000000101', true, 'To do', false],
      ['1200000000000102', true, 'To do', false],
      ['1200000000000103', true, 'To do', false],
      ['1200000000000104', true, 'To do', false],
      ['1200000000000105', false, null, false],
      ['1200000000000106', true, 'In progress', false],
      ['1200000000000107', true, 'Review', false],
      ['1200000000000108', true, 'Done', true],
    ])
    expect(seeded.dependencies).toEqual([])
  })

  it('answers the sections and the custom fields of the project, wrapped in data', async () => {
    const sections = await (await call(`/projects/${PROJECT}/sections`, { method: 'GET' })).json()
    const settings = await (await call(`/projects/${PROJECT}/custom_field_settings`, { method: 'GET' })).json()

    expect(sections.data.map(({ name }: { name: string }) => name)).toEqual(['To do', 'In progress', 'Review', 'Done'])
    expect(
      settings.data.map(({ custom_field: field }: { custom_field: { name: string; resource_subtype: string } }) => [
        field.name,
        field.resource_subtype,
      ]),
    ).toEqual([
      ['Stage', 'enum'],
      ['Notes', 'text'],
    ])
  })

  it('answers 404 for the sections of another project', async () => {
    const response = await call('/projects/1200000000000002/sections', { method: 'GET' })

    expect(response.status).toBe(404)
  })

  it('answers a task with its project and its section', async () => {
    const task = await (await call('/tasks/1200000000000101', { method: 'GET' })).json()

    expect(task.data).toMatchObject({
      gid: '1200000000000101',
      name: 'Expense reports',
      projects: [{ gid: PROJECT }],
      memberships: [{ project: { gid: PROJECT }, section: { gid: SECTION.todo, name: 'To do' } }],
    })
  })

  it('answers 404 for an unknown task gid', async () => {
    const response = await call('/tasks/1200000000000999', { method: 'GET' })

    expect(response.status).toBe(404)
  })

  it('refuses a call with a wrong token', async () => {
    const response = await call('/tasks', { data: newTask(), token: 'nope' })

    expect(response.status).toBe(401)
    expect((await state()).tasks).toHaveLength(8)
  })

  it('refuses a task created into another project', async () => {
    const response = await call('/tasks', { data: newTask({ projects: ['1200000000000002'] }) })

    expect(response.status).toBe(400)
    expect((await state()).tasks).toHaveLength(8)
  })

  it('refuses a task with no name', async () => {
    const response = await call('/tasks', { data: newTask({ name: '' }) })

    expect(response.status).toBe(400)
    expect((await state()).tasks).toHaveLength(8)
  })

  it('refuses a task with an unknown tag', async () => {
    const response = await call('/tasks', { data: newTask({ tags: ['1200000000000032'] }) })

    expect(response.status).toBe(400)
    expect((await state()).tasks).toHaveLength(8)
  })

  it('creates a task, then a subtask, allocating 1200000000000109 then 1200000000000110', async () => {
    const task = await call('/tasks', { data: newTask({ name: 'First', tags: [TAG] }) })
    const subtask = await call('/tasks/1200000000000101/subtasks', { data: newTask({ name: 'Second' }) })

    expect(task.status).toBe(201)
    expect((await task.json()).data).toMatchObject({ gid: '1200000000000109' })
    expect((await subtask.json()).data).toMatchObject({ gid: '1200000000000110', parent: { gid: '1200000000000101' } })
    expect((await state()).tasks.slice(8)).toMatchObject([
      { gid: '1200000000000109', name: 'First', html_notes: '<body>Body</body>', section: 'To do', tags: [TAG] },
      { gid: '1200000000000110', name: 'Second', parent: '1200000000000101', section: 'To do', tags: [] },
    ])
    expect((await taskOf('1200000000000109'))?.parent).toBeUndefined()
  })

  it('refuses a subtask of an unknown task', async () => {
    const response = await call('/tasks/1200000000000999/subtasks', { data: newTask() })

    expect(response.status).toBe(404)
    expect((await state()).tasks).toHaveLength(10)
  })

  it('allocates the gid after the highest one, not after the count', async () => {
    const response = await call('/tasks', { data: newTask(), port: GAP_PORT })

    expect((await response.json()).data).toMatchObject({ gid: '1200000000000110' })
    expect((await state(GAP_PORT)).tasks).toHaveLength(3)
  })

  it('adds a task of another project to the project, in the section named', async () => {
    const response = await call('/tasks/1200000000000105/addProject', {
      data: { project: PROJECT, section: SECTION.inProgress },
    })

    expect(response.status).toBe(200)
    expect(await taskOf('1200000000000105')).toMatchObject({
      inProject: true,
      section: 'In progress',
      moves: [{ field: 'section', from: null, to: 'In progress' }],
    })
  })

  it('refuses to add a task to another project', async () => {
    const response = await call('/tasks/1200000000000102/addProject', { data: { project: '1200000000000002' } })

    expect(response.status).toBe(400)
    expect(await taskOf('1200000000000102')).toMatchObject({ section: 'To do', moves: [] })
  })

  it('refuses a section the project lacks', async () => {
    const response = await call('/sections/1200000000000019/addTask', { data: { task: '1200000000000102' } })

    expect(response.status).toBe(404)
    expect(await taskOf('1200000000000102')).toMatchObject({ section: 'To do', moves: [] })
  })

  it('refuses to place an unknown task', async () => {
    const response = await call(`/sections/${SECTION.review}/addTask`, { data: { task: '1200000000000999' } })

    expect(response.status).toBe(400)
    expect((await state()).tasks).toHaveLength(10)
  })

  it('refuses to place a task that is not in the project, and moves nothing', async () => {
    const response = await call(`/sections/${SECTION.review}/addTask`, {
      data: { task: '1200000000000109' },
      port: OUTSIDE_PORT,
    })

    expect(response.status).toBe(400)
    expect(await taskOf('1200000000000109', OUTSIDE_PORT)).toMatchObject({ inProject: false, section: null, moves: [] })
  })

  it('refuses to add a task to a section the project lacks, and moves nothing', async () => {
    const response = await call('/tasks/1200000000000102/addProject', {
      data: { project: PROJECT, section: '1200000000000019' },
    })

    expect(response.status).toBe(400)
    expect(await taskOf('1200000000000102')).toMatchObject({ section: 'To do', moves: [] })
  })

  it('refuses a field option on a task outside the project, and moves nothing', async () => {
    const response = await call('/tasks/1200000000000109', {
      method: 'PUT',
      data: { custom_fields: { [STAGE.field]: STAGE.waitingForPo } },
      port: OUTSIDE_PORT,
    })

    expect(response.status).toBe(400)
    expect(await taskOf('1200000000000109', OUTSIDE_PORT)).toMatchObject({ fields: {}, moves: [] })
  })

  it('adds a task to the section To do when it names none', async () => {
    const response = await call('/tasks/1200000000000109/addProject', {
      data: { project: PROJECT },
      port: OUTSIDE_PORT,
    })

    expect(response.status).toBe(200)
    expect(await taskOf('1200000000000109', OUTSIDE_PORT)).toMatchObject({
      inProject: true,
      section: 'To do',
      moves: [{ field: 'section', from: null, to: 'To do' }],
    })
  })

  it('refuses a body that is not JSON with 400, and keeps serving', async () => {
    const response = await fetch(`http://127.0.0.1:${PORT}/tasks`, {
      method: 'POST',
      headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
      body: 'not json',
    })

    expect(response.status).toBe(400)
    expect((await state()).tasks).toHaveLength(10)
  })

  it('refuses a DELETE on a task with 405', async () => {
    const response = await call('/tasks/1200000000000102', { method: 'DELETE' })

    expect(response.status).toBe(405)
    expect(await taskOf('1200000000000102')).toMatchObject({ name: 'Expense storage and rules', moves: [] })
  })

  it('refuses a POST on the sections of the project with 405', async () => {
    const response = await call(`/projects/${PROJECT}/sections`, { data: { name: 'Blocked' } })

    expect(response.status).toBe(405)
  })

  it('refuses a field option the field lacks', async () => {
    const response = await call('/tasks/1200000000000102', {
      method: 'PUT',
      data: { custom_fields: { [STAGE.field]: '1200000000000029' } },
    })

    expect(response.status).toBe(400)
    expect(await taskOf('1200000000000102')).toMatchObject({ fields: {}, moves: [] })
  })

  it('stores a dependency of a task on its blocker', async () => {
    const response = await call('/tasks/1200000000000104/addDependencies', {
      data: { dependencies: ['1200000000000103'] },
    })

    expect(response.status).toBe(200)
    expect((await state()).dependencies).toEqual([DEPENDENCY])
  })

  it('refuses a dependency on an unknown task and stores nothing', async () => {
    const response = await call('/tasks/1200000000000104/addDependencies', {
      data: { dependencies: ['1200000000000999'] },
    })

    expect(response.status).toBe(400)
    expect((await state()).dependencies).toEqual([DEPENDENCY])
  })

  it('refuses an empty list of dependencies, and stores nothing', async () => {
    const response = await call('/tasks/1200000000000104/addDependencies', { data: { dependencies: [] } })

    expect(response.status).toBe(400)
    expect((await state()).dependencies).toEqual([DEPENDENCY])
  })

  it('moves a task to a section, a field option and completed, and keeps the moves and the dependencies after a restart', async () => {
    const placed = await call(`/sections/${SECTION.review}/addTask`, { data: { task: '1200000000000102' } })
    const updated = await call('/tasks/1200000000000102', {
      method: 'PUT',
      data: { custom_fields: { [STAGE.field]: STAGE.waitingForPo }, completed: true },
    })
    const moved = {
      section: 'Review',
      fields: { Stage: 'Waiting for PO' },
      completed: true,
      moves: [
        { field: 'section', from: 'To do', to: 'Review' },
        { field: 'Stage', from: null, to: 'Waiting for PO' },
        { field: 'completed', from: false, to: true },
      ],
    }

    expect([placed.status, updated.status]).toEqual([200, 200])
    expect(await taskOf('1200000000000102')).toMatchObject(moved)

    await start(RESTART_PORT, join(dir, 'tasks.json'))
    const restarted = await state(RESTART_PORT)

    expect(restarted.tasks.find((task) => task.gid === '1200000000000102')).toMatchObject(moved)
    expect(restarted.dependencies).toEqual([DEPENDENCY])
  })

  it('records no move when a task is placed or set to what it already has', async () => {
    await call(`/sections/${SECTION.review}/addTask`, { data: { task: '1200000000000102' } })
    await call('/tasks/1200000000000102', {
      method: 'PUT',
      data: { custom_fields: { [STAGE.field]: STAGE.waitingForPo }, completed: true },
    })
    const placed = await call(`/sections/${SECTION.review}/addTask`, { data: { task: '1200000000000102' } })
    const updated = await call('/tasks/1200000000000102', {
      method: 'PUT',
      data: { custom_fields: { [STAGE.field]: STAGE.waitingForPo }, completed: true },
    })

    expect([placed.status, updated.status]).toEqual([200, 200])
    expect((await taskOf('1200000000000102'))?.moves).toHaveLength(3)
  })

  it('records no move when a task is added again to the section it is in', async () => {
    const response = await call('/tasks/1200000000000103/addProject', {
      data: { project: PROJECT, section: SECTION.todo },
    })

    expect(response.status).toBe(200)
    expect(await taskOf('1200000000000103')).toMatchObject({ section: 'To do', moves: [] })
  })

  it('answers 404 for a path the stub does not serve', async () => {
    const response = await call('/tasks/1200000000000101/stories', { method: 'GET' })

    expect(response.status).toBe(404)
  })
})

describe('the startup of the Asana stub', () => {
  const run = (env: Record<string, string>) =>
    spawnSync('node', [SCRIPT], {
      // biome-ignore lint/style/noProcessEnv: the stub runs on the machine's PATH
      env: { PATH: process.env.PATH, ...env },
      stdio: 'ignore',
      timeout: 10_000,
    })

  it('exits with 2 when ASANA_TOKEN is unset', () => {
    expect(run({ ASANA_STUB_PORT: String(CORRUPT_PORT), ASANA_STUB_STATE: join(dir, 'unset.json') }).status).toBe(2)
  })

  it('refuses a state file that is not JSON instead of reseeding it', () => {
    const file = join(dir, 'corrupt.json')
    writeFileSync(file, 'not json')

    const { status } = run({ ASANA_TOKEN: TOKEN, ASANA_STUB_PORT: String(CORRUPT_PORT), ASANA_STUB_STATE: file })

    expect(status).toBe(1)
    expect(readFileSync(file, 'utf8')).toBe('not json')
  })
})
