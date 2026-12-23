#!/usr/bin/env node
// A local Asana stub for `pnpm demo:replay --tracker asana`: the REST calls the Asana adapter makes, on
// http://127.0.0.1:7093 (ASANA_STUB_PORT), with a bearer token on ASANA_TOKEN, for the project 1200000000000001. Every
// body goes in and out wrapped in `{ data }`, as Asana's. It keeps its state in demo/.state/asana/tasks.json
// (ASANA_STUB_STATE), so a resumed replay finds it as it was, and seeds that file when missing: the task
// 1200000000000101, the expense reports feature, the tasks …102 to …104, one per work item of the plan, …105, a task
// of another project, …106 and …107, in the sections `In progress` and `Review`, and …108, completed in `Done`. The
// project has the sections `To do`, `In progress`, `Review` and `Done`, the enum field `Stage` and the text field
// `Notes`; the workspace has the tag `bernard`, 1200000000000031.
// GET /projects/{gid}/sections and /projects/{gid}/custom_field_settings; GET /projects/{gid}/tasks, the project's
// tasks in its order, without the completed ones with `completed_since=now`, `limit` (1 to 100) at a time after
// `offset`, each with its name and memberships; GET /tasks/{gid} (404 for an unknown gid);
// POST /tasks and POST /tasks/{gid}/subtasks (only into the project, with known tags; the gid after the highest, in
// the section `To do`); POST /tasks/{gid}/addProject (with an optional `section`), POST /sections/{gid}/addTask,
// PUT /tasks/{gid} (`custom_fields` maps a field gid to an option gid, and `completed`) and
// POST /tasks/{gid}/addDependencies (`dependencies`: the gids blocking the task).
// GET /__tasks returns `{ tasks: [{ gid, name, html_notes, inProject, section, fields, completed, parent?, tags,
// moves: [{ at, field, from, to }] }], dependencies: [{ blocker, blocked }] }`: `fields` maps a field name to its
// option name, `moves` is the history of the task's section, fields and completion.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const PORT = Number(process.env.ASANA_STUB_PORT ?? 7093)
const PROJECT = '1200000000000001'
const STATE =
  process.env.ASANA_STUB_STATE ?? join(dirname(fileURLToPath(import.meta.url)), '../../.state/asana/tasks.json')
const SECTIONS = [
  { gid: '1200000000000011', name: 'To do' },
  { gid: '1200000000000012', name: 'In progress' },
  { gid: '1200000000000013', name: 'Review' },
  { gid: '1200000000000014', name: 'Done' },
]
const FIELDS = [
  {
    gid: '1200000000000021',
    name: 'Stage',
    resource_subtype: 'enum',
    enum_options: [
      { gid: '1200000000000022', name: 'Not started' },
      { gid: '1200000000000023', name: 'In progress' },
      { gid: '1200000000000024', name: 'Waiting for PO' },
      { gid: '1200000000000025', name: 'Done' },
    ],
  },
  { gid: '1200000000000026', name: 'Notes', resource_subtype: 'text' },
]
const TAGS = ['1200000000000031']

const { ASANA_TOKEN } = process.env
if (!ASANA_TOKEN) {
  console.error('asana-stub: set ASANA_TOKEN')
  process.exit(2)
}

function seed() {
  const task = (gid, { name, html_notes = '', inProject = true, section = 'To do', completed = false }) => ({
    gid,
    name,
    html_notes,
    inProject,
    section: inProject ? section : null,
    fields: {},
    completed,
    tags: [],
    moves: [],
  })
  const tasks = [
    task('1200000000000101', {
      name: 'Expense reports',
      html_notes: [
        '<body>Employees declare the expenses they paid for the company, and see what they declared each month.',
        '<h2>Use cases</h2>',
        '<ul><li><strong>Submit an expense</strong>: its date, category, amount and an optional label.</li><li><strong>See a month’s summary</strong>: the total per category and overall.</li></ul>',
        'The plan is <code>docs/features/task-1200000000000101/plan.md</code>.</body>',
      ].join('\n'),
    }),
    task('1200000000000102', { name: 'Expense storage and rules' }),
    task('1200000000000103', { name: 'Submit an expense' }),
    task('1200000000000104', { name: 'Monthly summary' }),
    task('1200000000000105', { name: 'Travel policy', inProject: false }),
    task('1200000000000106', { name: 'Receipt photos', section: 'In progress' }),
    task('1200000000000107', { name: 'Expense approval', section: 'Review' }),
    task('1200000000000108', { name: 'Expense categories', section: 'Done', completed: true }),
  ]
  return { tasks, dependencies: [] }
}

function load() {
  try {
    return JSON.parse(readFileSync(STATE, 'utf8'))
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error
    }
    const state = seed()
    save(state)
    return state
  }
}

function save(state) {
  mkdirSync(dirname(STATE), { recursive: true })
  writeFileSync(STATE, `${JSON.stringify(state, null, 2)}\n`)
}

const state = load()
const { tasks, dependencies } = state
const byGid = (gid) => tasks.find((task) => task.gid === gid)
const nextGid = () => String(Math.max(0, ...tasks.map((task) => Number(task.gid))) + 1)
const errors = (message) => ({ errors: [{ message }] })

function readData({ request, send }, onData) {
  let body = ''
  request.on('data', (chunk) => {
    body += chunk
  })
  request.on('end', () => {
    let parsed
    try {
      parsed = JSON.parse(body || '{}')
    } catch {
      return send(400, errors('Could not parse request data, invalid JSON'))
    }
    onData(parsed?.data ?? {})
  })
}

const sectionGid = (name) => SECTIONS.find((section) => section.name === name)?.gid
const membershipsOf = (task) =>
  task.inProject ? [{ project: { gid: PROJECT }, section: { gid: sectionGid(task.section), name: task.section } }] : []
const apiTask = (task) => ({
  gid: task.gid,
  name: task.name,
  html_notes: task.html_notes,
  completed: task.completed,
  parent: task.parent === undefined ? null : { gid: task.parent },
  projects: task.inProject ? [{ gid: PROJECT }] : [],
  memberships: membershipsOf(task),
})

function recordMove(task, { field, to }) {
  const from = field === 'section' ? task.section : field === 'completed' ? task.completed : task.fields[field]
  task.moves.push({ at: new Date().toISOString(), field, from: from ?? null, to })
}

function createTask({ name, html_notes, projects, tags = [], assignee, parent }, send) {
  if (!name) {
    return send(400, errors('name: Missing input'))
  }
  if (!Array.isArray(projects) || projects.length !== 1 || projects[0] !== PROJECT) {
    return send(400, errors(`projects: Not a recognized ID: ${JSON.stringify(projects)}`))
  }
  const unknown = tags.find((tag) => !TAGS.includes(tag))
  if (unknown !== undefined) {
    return send(400, errors(`tags: Not a recognized ID: ${unknown}`))
  }
  const task = {
    gid: nextGid(),
    name,
    html_notes: html_notes ?? '',
    inProject: true,
    section: SECTIONS[0].name,
    fields: {},
    completed: false,
    ...(parent !== undefined && { parent }),
    tags,
    ...(assignee !== undefined && { assignee }),
    moves: [],
  }
  tasks.push(task)
  save(state)
  send(201, { data: apiTask(task) })
}

function addProject({ task, body: { project, section } }, send) {
  if (project !== PROJECT) {
    return send(400, errors(`project: Not a recognized ID: ${project}`))
  }
  const target = section === undefined ? SECTIONS[0] : SECTIONS.find((candidate) => candidate.gid === section)
  if (target === undefined) {
    return send(400, errors(`section: Not a recognized ID: ${section}`))
  }
  if (!task.inProject || task.section !== target.name) {
    recordMove(task, { field: 'section', to: target.name })
  }
  task.inProject = true
  task.section = target.name
  save(state)
  send(200, { data: {} })
}

function addTask({ section, body: { task: gid } }, send) {
  const task = byGid(gid)
  if (task === undefined || !task.inProject) {
    return send(400, errors(`task: ${gid} is not a task of the project of the section`))
  }
  if (task.section !== section.name) {
    recordMove(task, { field: 'section', to: section.name })
    task.section = section.name
    save(state)
  }
  send(200, { data: {} })
}

function update({ task, body: { custom_fields: customFields = {}, completed } }, send) {
  const options = []
  for (const [fieldGid, optionGid] of Object.entries(customFields)) {
    const field = FIELDS.find((candidate) => candidate.gid === fieldGid)
    const option = field?.enum_options?.find((candidate) => candidate.gid === optionGid)
    if (!task.inProject || option === undefined) {
      return send(400, errors(`custom_fields: ${fieldGid} cannot take ${optionGid} on this task`))
    }
    options.push([field.name, option.name])
  }
  for (const [name, option] of options) {
    if (task.fields[name] !== option) {
      recordMove(task, { field: name, to: option })
      task.fields[name] = option
    }
  }
  if (completed !== undefined && completed !== task.completed) {
    recordMove(task, { field: 'completed', to: completed })
    task.completed = completed
  }
  save(state)
  send(200, { data: apiTask(task) })
}

function addDependencies({ task, body: { dependencies: blockers = [] } }, send) {
  if (blockers.length === 0 || blockers.some((gid) => byGid(gid) === undefined)) {
    return send(400, errors(`dependencies: Not a recognized ID: ${JSON.stringify(blockers)}`))
  }
  for (const blocker of blockers) {
    dependencies.push({ blocker, blocked: task.gid })
  }
  save(state)
  send(200, { data: {} })
}

function projectTasks(query, send) {
  const limit = Number(query.get('limit') ?? 100)
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    return send(400, errors('limit: Must be between 1 and 100'))
  }
  const listed = tasks.filter((task) => task.inProject && !(query.get('completed_since') === 'now' && task.completed))
  const start = Number(query.get('offset') ?? 0)
  const end = start + limit
  send(200, {
    data: listed
      .slice(start, end)
      .map((task) => ({ gid: task.gid, name: task.name, memberships: membershipsOf(task) })),
    next_page: end < listed.length ? { offset: String(end) } : null,
  })
}

function projectRoute({ request, gid, resource, query }, send) {
  if (gid !== PROJECT) {
    return send(404, errors('project: Unknown object'))
  }
  if (request.method !== 'GET') {
    return send(405, errors('Method not allowed'))
  }
  if (resource === 'tasks') {
    return projectTasks(query, send)
  }
  if (resource === 'sections') {
    return send(200, { data: SECTIONS.map(({ gid: sectionGid, name }) => ({ gid: sectionGid, name })) })
  }
  return send(200, {
    data: FIELDS.map((field) => ({ gid: `${field.gid}0`, custom_field: field })),
  })
}

const TASK_ACTIONS = {
  'POST subtasks': ({ task, body }, send) => createTask({ ...body, parent: task.gid }, send),
  'POST addProject': addProject,
  'POST addDependencies': addDependencies,
  PUT: update,
}

function taskRoute({ request, gid, action }, send) {
  const task = byGid(gid)
  if (task === undefined) {
    return send(404, errors('task: Unknown object'))
  }
  if (request.method === 'GET' && action === undefined) {
    return send(200, { data: apiTask(task) })
  }
  const taskAction = TASK_ACTIONS[action === undefined ? request.method : `${request.method} ${action}`]
  if (taskAction === undefined) {
    return send(405, errors('Method not allowed'))
  }
  readData({ request, send }, (body) => taskAction({ task, body }, send))
}

const server = createServer((request, response) => {
  const send = (status, body) => {
    response.writeHead(status, { 'content-type': 'application/json' })
    response.end(body === undefined ? undefined : JSON.stringify(body))
  }
  const url = new URL(request.url ?? '/', `http://127.0.0.1:${PORT}`)
  if (url.pathname === '/__tasks') {
    return send(200, { tasks, dependencies })
  }
  if (request.headers.authorization !== `Bearer ${ASANA_TOKEN}`) {
    return send(401, errors('Not Authorized'))
  }

  if (request.method === 'POST' && url.pathname === '/tasks') {
    return readData({ request, send }, (body) => createTask(body, send))
  }
  const [, project, resource] =
    url.pathname.match(/^\/projects\/([^/]+)\/(sections|custom_field_settings|tasks)$/) ?? []
  if (project !== undefined) {
    return projectRoute({ request, gid: project, resource, query: url.searchParams }, send)
  }
  const [, sectionGidOf] = url.pathname.match(/^\/sections\/([^/]+)\/addTask$/) ?? []
  if (sectionGidOf !== undefined) {
    const section = SECTIONS.find((candidate) => candidate.gid === sectionGidOf)
    if (section === undefined || request.method !== 'POST') {
      return send(404, errors('section: Unknown object'))
    }
    return readData({ request, send }, (body) => addTask({ section, body }, send))
  }
  const [, task, action] = url.pathname.match(/^\/tasks\/([^/]+)(?:\/(subtasks|addProject|addDependencies))?$/) ?? []
  if (task !== undefined) {
    return taskRoute({ request, gid: task, action }, send)
  }
  send(404, errors('Not Found'))
})

server.listen(PORT, '127.0.0.1', () => console.log(`asana-stub: project ${PROJECT} on http://127.0.0.1:${PORT}`))
