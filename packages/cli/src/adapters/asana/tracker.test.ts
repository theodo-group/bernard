import { createServer, type Server } from 'node:http'
import { readEnv, secretsOf } from '@bernard/contracts/env'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConfigError } from '#cli/config.ts'
import { ASANA_ENV } from './env.ts'
import { createAsanaTracker } from './tracker.ts'

const TOKEN = 'secret'
const PROJECT = '1200000000000001'
const FULL = { ASANA_TOKEN: TOKEN, ASANA_PROJECT: PROJECT }

const asana = (vars: Record<string, string>, options: Partial<Parameters<typeof createAsanaTracker>[1]> = {}) =>
  createAsanaTracker(readEnv(ASANA_ENV, vars), { statuses: {}, ...options })

describe('the Asana tracker environment', () => {
  it.each(['ASANA_TOKEN', 'ASANA_PROJECT'])('refuses a machine without %s, naming it', (name) => {
    const vars = Object.fromEntries(Object.entries(FULL).filter(([variable]) => variable !== name))
    expect(() => asana(vars)).toThrow(
      `\`adapters.tracker\` is Asana: set ${name} in the working copy's environment, or forward them with \`--forward <NAME>\``,
    )
  })

  it('names every missing variable', () => {
    expect(() => asana({})).toThrow('set ASANA_TOKEN and ASANA_PROJECT in')
  })

  it('takes a machine without ASANA_API_URL', () => {
    expect(() => asana(FULL)).not.toThrow()
  })

  it.each(['acme', '12a', 'https://app.asana.com/0/1200000000000001/1'])(
    'refuses the project %s, not a gid',
    (project) => {
      expect(() => asana({ ...FULL, ASANA_PROJECT: project })).toThrow(
        new ConfigError(
          `ASANA_PROJECT is \`${project}\`: it must be the gid of a project, such as \`1200000000000001\``,
        ),
      )
    },
  )

  it('declares the token, and only it, a secret to redact', () => {
    expect(secretsOf(ASANA_ENV, readEnv(ASANA_ENV, { ...FULL, ASANA_API_URL: 'http://asana.test' }))).toEqual([
      { name: 'ASANA_TOKEN', value: TOKEN },
    ])
  })
})

describe('the Asana tracker keys', () => {
  const tracker = asana(FULL)

  it.each([
    ['1201234567890123', '1201234567890123'],
    ['https://app.asana.com/0/1200000000000001/1201234567890123', '1201234567890123'],
    ['https://app.asana.com/0/1200000000000001/1201234567890123/f', '1201234567890123'],
    ['app.asana.com/0/1200000000000001/1201234567890123', '1201234567890123'],
    ['https://app.asana.com/1/1100000000000001/project/1200000000000001/task/1201234567890123', '1201234567890123'],
    [
      'https://app.asana.com/1/1100000000000001/project/1200000000000001/task/1201234567890123?focus=true',
      '1201234567890123',
    ],
  ])('reads %s as %s', (value, key) => {
    expect(tracker.keyOf(value)).toBe(key)
  })

  it.each([
    '',
    'abc',
    '12a',
    '#331',
    'PRO-1',
    'https://app.asana.com/0/1200000000000001',
    'https://app.asana.com/0/1200000000000001/1201234567890123/g',
    'https://example.com/0/1200000000000001/1201234567890123',
    'https://app.asana.com/1/1100000000000001/project/1200000000000001/list',
    'https://app.asana.com/1/1100000000000001/task/1201234567890123',
  ])('has no key in %s', (value) => {
    expect(tracker.keyOf(value)).toBeUndefined()
  })

  it('names the feature after the task gid', () => {
    expect(tracker.featureOf('1201234567890123')).toBe('task-1201234567890123')
  })
})

describe('the Asana tracker on the endpoints', () => {
  type Call = { method: string; url: string; authorization: string | undefined; body: unknown }
  type Answer = { status: number; body: unknown }
  let server: Server
  let calls: Call[] = []
  let answers: Record<string, Answer> = {}
  let base = ''

  const Task = '1201234567890123'
  const SectionsUrl = `/projects/${PROJECT}/sections?opt_fields=name`
  const SettingsUrl = `/projects/${PROJECT}/custom_field_settings?opt_fields=custom_field.gid,custom_field.name,custom_field.resource_subtype,custom_field.enum_options.gid,custom_field.enum_options.name`
  const MembershipsUrl = `/tasks/${Task}?opt_fields=memberships.project.gid`
  const ok = (data: unknown): Answer => ({ status: 200, body: { data } })
  const Sections = ok([
    { gid: '301', name: 'In progress' },
    { gid: '302', name: 'Review' },
  ])
  const Settings = ok([
    {
      custom_field: {
        gid: '401',
        name: 'Stage',
        resource_subtype: 'enum',
        enum_options: [
          { gid: '501', name: 'Dev' },
          { gid: '502', name: 'Waiting for PO' },
        ],
      },
    },
    { custom_field: { gid: '402', name: 'Estimate', resource_subtype: 'number' } },
  ])
  const inProject = ok({ memberships: [{ project: { gid: PROJECT } }] })
  const elsewhere = ok({ memberships: [{ project: { gid: '1299999999999999' } }] })
  const projectAnswers = { [`GET ${SectionsUrl}`]: Sections, [`GET ${SettingsUrl}`]: Settings }

  beforeAll(async () => {
    server = createServer((request, response) => {
      let raw = ''
      request.on('data', (chunk) => {
        raw += chunk
      })
      request.on('end', () => {
        const key = `${request.method} ${request.url}`
        calls.push({
          method: request.method ?? '',
          url: request.url ?? '',
          authorization: request.headers.authorization,
          body: raw === '' ? undefined : JSON.parse(raw),
        })
        const answer = answers[key] ?? { status: 404, body: { errors: [{ message: 'Not found' }] } }
        response.writeHead(answer.status, { 'content-type': 'application/json' })
        response.end(JSON.stringify(answer.body))
      })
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
    answers = {}
  })

  const tracker = (options: Partial<Parameters<typeof createAsanaTracker>[1]> = {}) =>
    asana({ ...FULL, ASANA_API_URL: `${base}/` }, options)
  const writes = () =>
    calls.filter(({ method }) => method !== 'GET').map(({ method, url, body }) => ({ method, url, body }))

  describe('reading a task', () => {
    it('reads its name as the title and its html_notes as Markdown, with the bearer token', async () => {
      answers = {
        [`GET /tasks/${Task}?opt_fields=name,html_notes,projects.gid`]: ok({
          name: 'Export invoices',
          html_notes: '<body>As <strong>CSV</strong>.</body>',
          projects: [{ gid: PROJECT }],
        }),
      }
      expect(await tracker().read(Task)).toEqual({ key: Task, title: 'Export invoices', markdown: 'As **CSV**.' })
      expect(calls[0]?.authorization).toBe(`Bearer ${TOKEN}`)
    })

    it('refuses a task outside the project', async () => {
      answers = {
        [`GET /tasks/${Task}?opt_fields=name,html_notes,projects.gid`]: ok({
          name: 'Elsewhere',
          html_notes: '<body></body>',
          projects: [{ gid: '1299999999999999' }],
        }),
      }
      await expect(tracker().read(Task)).rejects.toThrow(
        `the task ${Task} is not a task of the Asana project ${PROJECT}`,
      )
    })
  })

  describe('finding a task', () => {
    const ExistsUrl = `GET /tasks/${Task}?opt_fields=projects.gid`

    it('finds a task of the project', async () => {
      answers = { [ExistsUrl]: ok({ projects: [{ gid: '1299999999999999' }, { gid: PROJECT }] }) }
      expect(await tracker().exists(Task)).toBe(true)
    })

    it('does not find a task outside the project', async () => {
      answers = { [ExistsUrl]: ok({ projects: [{ gid: '1299999999999999' }] }) }
      expect(await tracker().exists(Task)).toBe(false)
    })

    it('does not find a task Asana answers 404 to', async () => {
      expect(await tracker().exists(Task)).toBe(false)
    })

    it('rejects on another failure, naming the call', async () => {
      answers = { [ExistsUrl]: { status: 500, body: { errors: [{ message: 'down' }] } } }
      await expect(tracker().exists(Task)).rejects.toThrow(
        `Asana answered 500 to GET /tasks/${Task}?opt_fields=projects.gid: {"errors":[{"message":"down"}]}`,
      )
    })
  })

  describe('checking the statuses', () => {
    const check = (statuses: Parameters<typeof createAsanaTracker>[1]['statuses']) =>
      tracker({ statuses }).checkStatuses()
    const prefix = '`adapters.tracker.statuses` does not match the Asana project: '

    it('passes statuses the project has', async () => {
      answers = projectAnswers
      await expect(
        check({ started: { section: 'In progress', fields: { Stage: 'Dev' }, completed: false } }),
      ).resolves.toBeUndefined()
    })

    it('names a section the project lacks', async () => {
      answers = projectAnswers
      await expect(check({ done: { section: 'Done' } })).rejects.toThrow(
        new ConfigError(`${prefix}the section "Done" is not in the project (done)`),
      )
    })

    it('names a field that is not on the project', async () => {
      answers = projectAnswers
      await expect(check({ started: { fields: { Team: 'Core' } } })).rejects.toThrow(
        new ConfigError(`${prefix}the field "Team" is not on the project (started)`),
      )
    })

    it('names a field that is not a single select', async () => {
      answers = projectAnswers
      await expect(check({ started: { fields: { Estimate: '3' } } })).rejects.toThrow(
        new ConfigError(`${prefix}the field "Estimate" is not a single select (started)`),
      )
    })

    it('names an option the field lacks', async () => {
      answers = projectAnswers
      await expect(check({ inReview: { fields: { Stage: 'Review' } } })).rejects.toThrow(
        new ConfigError(`${prefix}"Review" is not an option of the field "Stage" (inReview)`),
      )
    })

    it('names every problem at once', async () => {
      answers = projectAnswers
      await expect(
        check({
          started: { section: 'Doing', fields: { Team: 'Core', Estimate: '3' } },
          done: { fields: { Stage: 'Shipped' }, completed: true },
        }),
      ).rejects.toThrow(
        new ConfigError(
          `${prefix}the section "Doing" is not in the project (started), the field "Team" is not on the project (started), the field "Estimate" is not a single select (started), "Shipped" is not an option of the field "Stage" (done)`,
        ),
      )
    })

    it('reads the project again after a failed read', async () => {
      const checked = tracker({ statuses: { inReview: { section: 'Review' } } })
      answers = { [`GET ${SectionsUrl}`]: { status: 500, body: {} }, [`GET ${SettingsUrl}`]: Settings }
      await expect(checked.checkStatuses()).rejects.toThrow(
        new ConfigError(
          `the tracker's Asana project cannot be read: Error: Asana answered 500 to GET ${SectionsUrl}: {}`,
        ),
      )
      answers = projectAnswers
      await expect(checked.checkStatuses()).resolves.toBeUndefined()
    })
  })

  describe('moving a task', () => {
    it('calls nothing for an event it maps to nothing', async () => {
      expect(await tracker({ statuses: { started: { section: 'In progress' } } }).move(Task, 'done')).toBeUndefined()
      expect(calls).toEqual([])
    })

    it('adds a task outside the project to it, in the section of the event', async () => {
      answers = {
        ...projectAnswers,
        [`GET ${MembershipsUrl}`]: elsewhere,
        [`POST /tasks/${Task}/addProject`]: ok({}),
      }
      expect(await tracker({ statuses: { inReview: { section: 'Review' } } }).move(Task, 'inReview')).toBe(
        'section "Review"',
      )
      expect(writes()).toEqual([
        { method: 'POST', url: `/tasks/${Task}/addProject`, body: { data: { project: PROJECT, section: '302' } } },
      ])
    })

    it('adds a task outside the project to it with no section when the event sets none', async () => {
      answers = {
        ...projectAnswers,
        [`GET ${MembershipsUrl}`]: elsewhere,
        [`POST /tasks/${Task}/addProject`]: ok({}),
        [`PUT /tasks/${Task}`]: ok({}),
      }
      expect(await tracker({ statuses: { done: { completed: true } } }).move(Task, 'done')).toBe('completed')
      expect(writes()).toEqual([
        { method: 'POST', url: `/tasks/${Task}/addProject`, body: { data: { project: PROJECT } } },
        { method: 'PUT', url: `/tasks/${Task}`, body: { data: { completed: true } } },
      ])
    })

    it('moves a task of the project to the section of the event', async () => {
      answers = { ...projectAnswers, [`GET ${MembershipsUrl}`]: inProject, 'POST /sections/301/addTask': ok({}) }
      expect(await tracker({ statuses: { started: { section: 'In progress' } } }).move(Task, 'started')).toBe(
        'section "In progress"',
      )
      expect(writes()).toEqual([{ method: 'POST', url: '/sections/301/addTask', body: { data: { task: Task } } }])
    })

    it('sets the fields and the completion of the event in one update', async () => {
      answers = {
        ...projectAnswers,
        [`GET ${MembershipsUrl}`]: inProject,
        'POST /sections/302/addTask': ok({}),
        [`PUT /tasks/${Task}`]: ok({}),
      }
      const label = await tracker({
        statuses: { blocked: { section: 'Review', fields: { Stage: 'Waiting for PO' }, completed: false } },
      }).move(Task, 'blocked')
      expect(label).toBe('section "Review", Stage = Waiting for PO, not completed')
      expect(writes()).toEqual([
        { method: 'POST', url: '/sections/302/addTask', body: { data: { task: Task } } },
        { method: 'PUT', url: `/tasks/${Task}`, body: { data: { custom_fields: { '401': '502' }, completed: false } } },
      ])
    })

    it('updates no field of a task of the project when the event only sets a section', async () => {
      answers = { ...projectAnswers, [`GET ${MembershipsUrl}`]: inProject, 'POST /sections/302/addTask': ok({}) }
      await tracker({ statuses: { inReview: { section: 'Review' } } }).move(Task, 'inReview')
      expect(writes().map(({ method }) => method)).toEqual(['POST'])
    })

    it('reads the sections and the fields of the project once over several moves', async () => {
      answers = { ...projectAnswers, [`GET ${MembershipsUrl}`]: inProject, [`PUT /tasks/${Task}`]: ok({}) }
      const moving = tracker({ statuses: { started: { fields: { Stage: 'Dev' } }, done: { completed: true } } })
      await moving.move(Task, 'started')
      await moving.move(Task, 'done')
      expect(calls.filter(({ url }) => url === SectionsUrl || url === SettingsUrl)).toHaveLength(2)
    })

    it('reads the project again after a failed read', async () => {
      const moving = tracker({ statuses: { started: { fields: { Stage: 'Dev' } } } })
      answers = { [`GET ${SectionsUrl}`]: Sections, [`GET ${SettingsUrl}`]: { status: 503, body: {} } }
      await expect(moving.move(Task, 'started')).rejects.toThrow(`Asana answered 503 to GET ${SettingsUrl}`)
      answers = { ...projectAnswers, [`GET ${MembershipsUrl}`]: inProject, [`PUT /tasks/${Task}`]: ok({}) }
      expect(await moving.move(Task, 'started')).toBe('Stage = Dev')
    })

    it('rejects naming the call Asana refuses', async () => {
      answers = {
        ...projectAnswers,
        [`GET ${MembershipsUrl}`]: inProject,
        [`PUT /tasks/${Task}`]: { status: 403, body: { errors: [{ message: 'Forbidden' }] } },
      }
      await expect(tracker({ statuses: { done: { completed: true } } }).move(Task, 'done')).rejects.toThrow(
        `Asana answered 403 to PUT /tasks/${Task}: {"errors":[{"message":"Forbidden"}]}`,
      )
    })

    it('rejects a section the project lacks before any call to the task', async () => {
      answers = projectAnswers
      await expect(tracker({ statuses: { done: { section: 'Done' } } }).move(Task, 'done')).rejects.toThrow(
        'the Asana project has no section "Done"',
      )
      expect(calls.some(({ url }) => url.startsWith('/tasks/'))).toBe(false)
    })

    it('rejects an option the project lacks before any call to the task', async () => {
      answers = projectAnswers
      await expect(
        tracker({ statuses: { done: { fields: { Stage: 'Shipped' } } } }).move(Task, 'done'),
      ).rejects.toThrow('the Asana project has no option "Shipped" of a field "Stage"')
      expect(calls.some(({ url }) => url.startsWith('/tasks/'))).toBe(false)
    })
  })

  describe('creating a task', () => {
    it('refuses to create a task when create is not set', async () => {
      await expect(tracker().create({ title: 'T', markdown: '' })).rejects.toThrow(
        '`adapters.tracker.create` is not set: the Asana tracker cannot create tasks',
      )
      expect(calls).toEqual([])
    })

    it('creates a task in the project, its description in HTML, and returns its gid', async () => {
      answers = { 'POST /tasks': ok({ gid: '1209000000000001' }) }
      expect(await tracker({ create: {} }).create({ title: 'Export', markdown: 'As **CSV** & more' })).toBe(
        '1209000000000001',
      )
      expect(writes()).toEqual([
        {
          method: 'POST',
          url: '/tasks',
          body: {
            data: {
              name: 'Export',
              html_notes: '<body>As <strong>CSV</strong> &amp; more</body>',
              projects: [PROJECT],
            },
          },
        },
      ])
    })

    it('creates a subtask of the parent, in the project', async () => {
      answers = { [`POST /tasks/${Task}/subtasks`]: ok({ gid: '1209000000000002' }) }
      expect(await tracker({ create: {} }).create({ title: 'Child', markdown: '', parent: Task })).toBe(
        '1209000000000002',
      )
      expect(writes()).toEqual([
        {
          method: 'POST',
          url: `/tasks/${Task}/subtasks`,
          body: { data: { name: 'Child', html_notes: '<body></body>', projects: [PROJECT] } },
        },
      ])
    })

    it('gives the created task the tags and the assignee of create', async () => {
      answers = { 'POST /tasks': ok({ gid: '1209000000000003' }) }
      await tracker({ create: { tags: ['601', '602'], assignee: 'dev@acme.test' } }).create({
        title: 'Tagged',
        markdown: '',
      })
      expect(writes()[0]?.body).toEqual({
        data: {
          name: 'Tagged',
          html_notes: '<body></body>',
          projects: [PROJECT],
          tags: ['601', '602'],
          assignee: 'dev@acme.test',
        },
      })
    })

    it('rejects naming the call when Asana refuses the task', async () => {
      answers = { 'POST /tasks': { status: 400, body: { errors: [{ message: 'bad tag' }] } } }
      await expect(tracker({ create: {} }).create({ title: 'T', markdown: '' })).rejects.toThrow(
        'Asana answered 400 to POST /tasks: {"errors":[{"message":"bad tag"}]}',
      )
    })
  })

  it('makes the blocked task depend on its blocker', async () => {
    answers = { 'POST /tasks/1209000000000002/addDependencies': ok({}) }
    await tracker().link({ from: '1209000000000001', to: '1209000000000002' })
    expect(writes()).toEqual([
      {
        method: 'POST',
        url: '/tasks/1209000000000002/addDependencies',
        body: { data: { dependencies: ['1209000000000001'] } },
      },
    ])
  })

  it('defaults the API URL to https://app.asana.com/api/1.0', async () => {
    const requested: string[] = []
    const real = globalThis.fetch
    globalThis.fetch = async (input) => {
      requested.push(String(input))
      return new Response('{}', { status: 404 })
    }
    try {
      await asana(FULL).exists(Task)
    } finally {
      globalThis.fetch = real
    }
    expect(requested).toEqual([`https://app.asana.com/api/1.0/tasks/${Task}?opt_fields=projects.gid`])
  })
})

describe('the Asana tracker listing the open tasks', () => {
  type Seeded = { gid: string; name: string; memberships?: unknown[] }
  const TasksUrl = `https://app.asana.com/api/1.0/projects/${PROJECT}/tasks?completed_since=now&opt_fields=name,memberships.project.gid,memberships.section.name`
  let seeded: Seeded[] = []
  let urls: string[] = []

  beforeEach(() => {
    seeded = []
    urls = []
    vi.stubGlobal('fetch', async (input: unknown) => {
      const url = new URL(String(input))
      urls.push(String(input))
      const start = Number(url.searchParams.get('offset') ?? 0)
      const end = start + Number(url.searchParams.get('limit'))
      return new Response(
        JSON.stringify({
          data: seeded.slice(start, end),
          next_page: end < seeded.length ? { offset: String(end), path: '/x', uri: 'https://x' } : null,
        }),
        { status: 200 },
      )
    })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const membership = (project: string, section: string) => ({ project: { gid: project }, section: { name: section } })
  const openOnes = (count: number): Seeded[] =>
    Array.from({ length: count }, (_, index) => ({ gid: String(1000 + index), name: `Task ${index}` }))

  it('asks the project for its tasks not completed, by pages of 100', async () => {
    await asana(FULL).open()
    expect(urls).toEqual([`${TasksUrl}&limit=100`])
  })

  it('lists the tasks in the project order, with the section of the project as status', async () => {
    seeded = [
      {
        gid: '1201',
        name: 'Export invoices',
        memberships: [membership('1299999999999999', 'Elsewhere'), membership(PROJECT, 'In progress')],
      },
      { gid: '1199', name: 'Import payroll', memberships: [membership(PROJECT, 'Review')] },
    ]
    expect(await asana(FULL).open()).toEqual({
      issues: [
        { key: '1201', title: 'Export invoices', status: 'In progress' },
        { key: '1199', title: 'Import payroll', status: 'Review' },
      ],
      partial: false,
    })
  })

  it('gives no status to a task without a membership of the project', async () => {
    seeded = [{ gid: '1201', name: 'Export', memberships: [membership('1299999999999999', 'Elsewhere')] }]
    expect((await asana(FULL).open()).issues).toEqual([{ key: '1201', title: 'Export' }])
  })

  it('follows next_page.offset until the last page', async () => {
    seeded = openOnes(250)
    const { issues, partial } = await asana(FULL).open()
    expect(urls).toEqual([
      `${TasksUrl}&limit=100`,
      `${TasksUrl}&limit=100&offset=100`,
      `${TasksUrl}&limit=100&offset=200`,
    ])
    expect(issues).toHaveLength(250)
    expect(issues.at(-1)).toEqual({ key: '1249', title: 'Task 249' })
    expect(partial).toBe(false)
  })

  it('stops at 500 tasks and marks the list partial when more are open', async () => {
    seeded = openOnes(501)
    const { issues, partial } = await asana(FULL).open()
    expect(urls).toHaveLength(5)
    expect(issues).toHaveLength(500)
    expect(partial).toBe(true)
  })

  it('lists 500 open tasks as a whole list', async () => {
    seeded = openOnes(500)
    expect((await asana(FULL).open()).partial).toBe(false)
  })

  it('lists the tasks without reading the sections the statuses are checked against', async () => {
    seeded = [{ gid: '1201', name: 'Export', memberships: [membership(PROJECT, 'Nowhere')] }]
    await asana(FULL, { statuses: { started: { section: 'Missing' } } }).open()
    expect(urls).toEqual([`${TasksUrl}&limit=100`])
  })

  it('rejects a listing Asana refuses', async () => {
    vi.stubGlobal('fetch', async () => new Response('{"errors":[{"message":"Forbidden"}]}', { status: 403 }))
    await expect(asana(FULL).open()).rejects.toThrow(
      `Asana answered 403 to GET /projects/${PROJECT}/tasks?completed_since=now`,
    )
  })
})
