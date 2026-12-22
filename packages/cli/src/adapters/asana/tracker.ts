import { missingOf } from '@bernard/contracts/env'
import type { NewIssue, Tracker, TrackerEvent, TrackerIssue } from '@bernard/contracts/tracker'
import { ConfigError } from '#cli/config.ts'
import { MissingVariablesError } from '#cli/trackers/missing-variables.ts'
import { openIssuesOf } from '#cli/trackers/open-issues.ts'
import { checked, data, field, type Method } from './api.ts'
import { ASANA_ENV, type AsanaEnv } from './env.ts'
import { htmlToMarkdown } from './html-to-markdown.ts'
import { markdownToHtml } from './markdown-to-html.ts'

interface Status {
  section?: string | undefined
  fields?: Record<string, string> | undefined
  completed?: boolean | undefined
}

type Statuses = Partial<Record<TrackerEvent, Status>>

interface Creation {
  tags?: string[] | undefined
  assignee?: string | undefined
}

interface Call {
  method: Method
  path: string
  body?: unknown
}

interface CustomField {
  gid: string
  options: Map<string, string> | undefined
}

interface Project {
  sections: Map<string, string>
  fields: Map<string, CustomField>
}

const GID = /^[0-9]+$/
const KEYS = [
  /^([0-9]+)$/,
  /^(?:https:\/\/)?app\.asana\.com\/0\/[0-9]+\/([0-9]+)(?:\/f)?\/?(?:\?\S*)?$/,
  /^(?:https:\/\/)?app\.asana\.com\/1\/[0-9]+\/project\/[0-9]+\/task\/([0-9]+)\/?(?:\?\S*)?$/,
]
const DEFAULT_API_URL = 'https://app.asana.com/api/1.0'
const OPEN_TASKS_FIELDS = 'opt_fields=name,memberships.project.gid,memberships.section.name'
const FIELDS_QUERY =
  'opt_fields=custom_field.gid,custom_field.name,custom_field.resource_subtype,custom_field.enum_options.gid,custom_field.enum_options.name'

export function createAsanaTracker(
  env: AsanaEnv,
  { statuses, create: creation }: { statuses: Statuses; create?: Creation | undefined },
): Tracker {
  const missing = missingOf(ASANA_ENV, env).filter((name) => name !== ASANA_ENV.apiUrl.name)
  if (missing.length > 0) {
    throw new MissingVariablesError({
      tracker: 'Asana',
      variables: missing,
      section: 'start-a-feature-from-an-asana-task',
    })
  }
  const project = String(env.project)
  if (!GID.test(project)) {
    throw new ConfigError(
      `ASANA_PROJECT is \`${project}\`: it must be the gid of a project, such as \`1200000000000001\``,
    )
  }
  const apiUrl = (env.apiUrl || DEFAULT_API_URL).replace(/\/+$/, '')
  const headers = {
    authorization: `Bearer ${env.token}`,
    accept: 'application/json',
    'content-type': 'application/json',
  }

  const call = ({ method, path, body }: Call): Promise<Response> =>
    fetch(`${apiUrl}${path}`, {
      method,
      headers,
      ...(body !== undefined && { body: JSON.stringify({ data: body }) }),
    })
  const json = async (request: Call): Promise<unknown> => data(await checked(await call(request), request))

  let projectRequest: Promise<Project> | undefined
  const loadedProject = (): Promise<Project> => {
    projectRequest ??= readProject().catch((error: unknown) => {
      projectRequest = undefined
      throw error
    })
    return projectRequest
  }

  async function readProject(): Promise<Project> {
    const [sections, settings] = await Promise.all([
      json({ method: 'GET', path: `/projects/${project}/sections?opt_fields=name` }),
      json({ method: 'GET', path: `/projects/${project}/custom_field_settings?${FIELDS_QUERY}` }),
    ])
    const fields = new Map<string, CustomField>()
    for (const setting of Array.isArray(settings) ? settings : []) {
      const custom = field(setting, 'custom_field')
      const options = field(custom, 'enum_options')
      fields.set(String(field(custom, 'name')), {
        gid: String(field(custom, 'gid')),
        options:
          field(custom, 'resource_subtype') === 'enum'
            ? new Map(
                (Array.isArray(options) ? options : []).map((option) => [
                  String(field(option, 'name')),
                  String(field(option, 'gid')),
                ]),
              )
            : undefined,
      })
    }
    return {
      sections: new Map(
        (Array.isArray(sections) ? sections : []).map((section) => [
          String(field(section, 'name')),
          String(field(section, 'gid')),
        ]),
      ),
      fields,
    }
  }

  const inProject = (projects: unknown): boolean =>
    Array.isArray(projects) && projects.some((candidate) => field(candidate, 'gid') === project)

  const place = async (key: string, section: string | undefined): Promise<void> => {
    const memberships = field(
      await json({ method: 'GET', path: `/tasks/${key}?opt_fields=memberships.project.gid` }),
      'memberships',
    )
    if (!inProject(Array.isArray(memberships) ? memberships.map((one) => field(one, 'project')) : [])) {
      await json({
        method: 'POST',
        path: `/tasks/${key}/addProject`,
        body: { project, ...(section !== undefined && { section }) },
      })
    } else if (section !== undefined) {
      await json({ method: 'POST', path: `/sections/${section}/addTask`, body: { task: key } })
    }
  }

  return {
    keyOf: (value) => KEYS.map((pattern) => pattern.exec(value)).find((match) => match !== null)?.[1],

    featureOf: (key) => `task-${key}`,

    async read(key): Promise<TrackerIssue> {
      const task = await json({ method: 'GET', path: `/tasks/${key}?opt_fields=name,html_notes,projects.gid` })
      if (!inProject(field(task, 'projects'))) {
        throw new Error(`the task ${key} is not a task of the Asana project ${project}`)
      }
      return {
        key,
        title: String(field(task, 'name') ?? ''),
        markdown: htmlToMarkdown(String(field(task, 'html_notes') ?? '')),
      }
    },

    async exists(key) {
      const path = `/tasks/${key}?opt_fields=projects.gid`
      const response = await call({ method: 'GET', path })
      if (response.status === 404) {
        return false
      }
      return inProject(field(await data(await checked(response, { method: 'GET', path })), 'projects'))
    },

    async checkStatuses() {
      const loaded = await loadedProject().catch((error: unknown) => {
        throw new ConfigError(`the tracker's Asana project cannot be read: ${String(error)}`)
      })
      const problems = projectProblems(loaded, statuses)
      if (problems.length > 0) {
        throw new ConfigError(`\`adapters.tracker.statuses\` does not match the Asana project: ${problems.join(', ')}`)
      }
    },

    open() {
      return openIssuesOf(async ({ size, cursor }) => {
        const path = `/projects/${project}/tasks?completed_since=now&${OPEN_TASKS_FIELDS}&limit=${size}${cursor === undefined ? '' : `&offset=${encodeURIComponent(cursor)}`}`
        const answer = await (await checked(await call({ method: 'GET', path }), { method: 'GET', path })).json()
        const listed = field(answer, 'data')
        const next = field(field(answer, 'next_page'), 'offset')
        return {
          issues: (Array.isArray(listed) ? listed : []).map((task) => {
            const memberships = field(task, 'memberships')
            const membership = (Array.isArray(memberships) ? memberships : []).find(
              (one) => field(field(one, 'project'), 'gid') === project,
            )
            const status = field(field(membership, 'section'), 'name')
            return {
              key: String(field(task, 'gid')),
              title: String(field(task, 'name') ?? ''),
              ...(typeof status === 'string' && { status }),
            }
          }),
          cursor: typeof next === 'string' ? next : undefined,
        }
      })
    },

    async move(key, event) {
      const mapped = statuses[event]
      if (mapped === undefined) {
        return undefined
      }
      const update = updateOf(await loadedProject(), mapped)
      await place(key, update.section)
      if (update.body !== undefined) {
        await json({ method: 'PUT', path: `/tasks/${key}`, body: update.body })
      }
      return labelOf(mapped)
    },

    async create({ title, markdown, parent }: NewIssue) {
      if (creation === undefined) {
        throw new Error('`adapters.tracker.create` is not set: the Asana tracker cannot create tasks')
      }
      const created = await json({
        method: 'POST',
        path: parent === undefined ? '/tasks' : `/tasks/${parent}/subtasks`,
        body: {
          name: title,
          html_notes: markdownToHtml(markdown),
          projects: [project],
          ...(creation.tags !== undefined && { tags: creation.tags }),
          ...(creation.assignee !== undefined && { assignee: creation.assignee }),
        },
      })
      return String(field(created, 'gid'))
    },

    async link({ from, to }) {
      await json({ method: 'POST', path: `/tasks/${to}/addDependencies`, body: { dependencies: [from] } })
    },
  }
}

function sectionOf(project: Project, name: string): string {
  const gid = project.sections.get(name)
  if (gid === undefined) {
    throw new Error(`the Asana project has no section "${name}"`)
  }
  return gid
}

function optionOf(project: Project, [name, option]: [string, string]): [string, string] {
  const target = project.fields.get(name)
  const optionGid = target?.options?.get(option)
  if (target === undefined || optionGid === undefined) {
    throw new Error(`the Asana project has no option "${option}" of a field "${name}"`)
  }
  return [target.gid, optionGid]
}

function updateOf(
  project: Project,
  { section, fields = {}, completed }: Status,
): { section: string | undefined; body: Record<string, unknown> | undefined } {
  const options = Object.entries(fields).map((entry) => optionOf(project, entry))
  const body = {
    ...(options.length > 0 && { custom_fields: Object.fromEntries(options) }),
    ...(completed !== undefined && { completed }),
  }
  return {
    section: section === undefined ? undefined : sectionOf(project, section),
    body: Object.keys(body).length > 0 ? body : undefined,
  }
}

function labelOf({ section, fields = {}, completed }: Status): string {
  return [
    ...(section === undefined ? [] : [`section "${section}"`]),
    ...Object.entries(fields).map(([name, option]) => `${name} = ${option}`),
    ...(completed === undefined ? [] : [completed ? 'completed' : 'not completed']),
  ].join(', ')
}

function projectProblems(project: Project, statuses: Statuses): string[] {
  return Object.entries(statuses).flatMap(([event, { section, fields = {} }]) => [
    ...(section === undefined || project.sections.has(section)
      ? []
      : [`the section "${section}" is not in the project (${event})`]),
    ...Object.entries(fields).flatMap(([name, option]) => {
      const target = project.fields.get(name)
      if (target === undefined) {
        return [`the field "${name}" is not on the project (${event})`]
      }
      if (target.options === undefined) {
        return [`the field "${name}" is not a single select (${event})`]
      }
      return target.options.has(option) ? [] : [`"${option}" is not an option of the field "${name}" (${event})`]
    }),
  ])
}
