import { missingOf } from '@bernard/contracts/env'
import type { NewIssue, Tracker, TrackerEvent, TrackerIssue } from '@bernard/contracts/tracker'
import { ConfigError } from '#cli/config.ts'
import { MissingVariablesError } from '#cli/trackers/missing-variables.ts'
import { openIssuesOf } from '#cli/trackers/open-issues.ts'
import { requiredField } from '#cli/trackers/required-field.ts'
import { adfToMarkdown } from './adf.ts'
import { JIRA_ENV, type JiraEnv } from './env.ts'
import { markdownToAdf } from './markdown.ts'

const KEY = /^[A-Z][A-Z0-9_]*-[1-9][0-9]*$/

/** Jira Cloud, over its REST API v3, with Basic auth on an API token. */
export function createJiraTracker(
  env: JiraEnv,
  {
    statuses,
    create: creation,
  }: { statuses: Partial<Record<TrackerEvent, string>>; create?: { issueType: string; linkType: string } | undefined },
): Tracker {
  const missing = missingOf(JIRA_ENV, env)
  if (missing.length > 0) {
    throw new MissingVariablesError({
      tracker: 'Jira',
      variables: missing,
      section: 'start-a-feature-from-a-jira-issue',
    })
  }
  const base = String(env.baseUrl).replace(/\/+$/, '')
  const project = String(env.project)
  const authorization = `Basic ${Buffer.from(`${env.email}:${env.apiToken}`).toString('base64')}`

  const call = ({ method, path, body }: { method: 'GET' | 'POST'; path: string; body?: unknown }): Promise<Response> =>
    fetch(`${base}/rest/api/3${path}`, {
      method,
      headers: {
        authorization,
        accept: 'application/json',
        ...(body !== undefined && { 'content-type': 'application/json' }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    })
  const json = async (path: string): Promise<unknown> =>
    (await checked(await call({ method: 'GET', path }), { method: 'GET', path })).json()
  const issuePath = (key: string, query: string) => `/issue/${encodeURIComponent(key)}${query}`

  return {
    keyOf: (value) => (KEY.test(value) ? value : undefined),

    featureOf: (key) => key.toLowerCase(),

    async read(key): Promise<TrackerIssue> {
      const issue = await json(issuePath(key, '?fields=summary,description'))
      const fields = field(issue, 'fields')
      return {
        key,
        title: String(field(fields, 'summary') ?? ''),
        markdown: adfToMarkdown(field(fields, 'description')),
      }
    },

    async exists(key) {
      if (key.slice(0, key.lastIndexOf('-')) !== project) {
        return false
      }
      const path = issuePath(key, '?fields=project')
      const response = await call({ method: 'GET', path })
      if (response.status === 404) {
        return false
      }
      const answer = await checked(response, { method: 'GET', path }).then((ok) => ok.json())
      return field(field(field(answer, 'fields'), 'project'), 'key') === project
    },

    async checkStatuses() {
      const types = await json(`/project/${encodeURIComponent(project)}/statuses`).catch((error: unknown) => {
        throw new ConfigError(`the tracker's workflow cannot be read: ${String(error)}`)
      })
      const names = (Array.isArray(types) ? types : []).flatMap((type) => {
        const listed = field(type, 'statuses')
        return (Array.isArray(listed) ? listed : []).map((status) =>
          required(status, { name: 'name', call: 'GET /project/{key}/statuses' }),
        )
      })
      const reachable = new Set(names)
      const unreachable = Object.entries(statuses).filter(([, status]) => !reachable.has(status))
      if (unreachable.length === 0) {
        return
      }
      const named = unreachable.map(([event, status]) => `"${status}" (${event})`).join(', ')
      throw new ConfigError(
        `\`adapters.tracker.statuses\` maps statuses that no transition of the project's workflow leads to: ${named}. The workflow reaches ${[...reachable].map((status) => `"${status}"`).join(', ')}`,
      )
    },

    open() {
      const path = '/search/jql'
      const jql = `project = "${project.replace(/["\\]/g, '\\$&')}" AND statusCategory != Done ORDER BY updated DESC`
      return openIssuesOf(async ({ size, cursor }) => {
        const body = {
          jql,
          fields: ['summary', 'status'],
          maxResults: size,
          ...(cursor !== undefined && { nextPageToken: cursor }),
        }
        const answer = await (
          await checked(await call({ method: 'POST', path, body }), { method: 'POST', path })
        ).json()
        const listed = field(answer, 'issues')
        const token = field(answer, 'nextPageToken')
        return {
          issues: (Array.isArray(listed) ? listed : []).map((issue) => {
            const fields = field(issue, 'fields')
            const status = field(field(fields, 'status'), 'name')
            return {
              key: required(issue, { name: 'key', call: 'POST /search/jql' }),
              title: String(field(fields, 'summary') ?? ''),
              ...(typeof status === 'string' && { status }),
            }
          }),
          cursor: field(answer, 'isLast') !== true && typeof token === 'string' ? token : undefined,
        }
      })
    },

    async move(key, event) {
      const status = statuses[event]
      if (status === undefined) {
        return undefined
      }
      const current = field(field(field(await json(issuePath(key, '?fields=status')), 'fields'), 'status'), 'name')
      if (current === status) {
        return status
      }
      const listed = field(await json(issuePath(key, '/transitions')), 'transitions')
      const transition = (Array.isArray(listed) ? listed : []).find(
        (candidate) => field(field(candidate, 'to'), 'name') === status,
      )
      if (transition === undefined) {
        throw new Error(`no transition of ${key} leads from ${String(current)} to ${status}`)
      }
      const path = issuePath(key, '/transitions')
      await checked(await call({ method: 'POST', path, body: { transition: { id: field(transition, 'id') } } }), {
        method: 'POST',
        path,
      })
      return status
    },

    async create({ title, markdown, parent }: NewIssue) {
      const path = '/issue'
      if (creation === undefined) {
        throw new Error('`adapters.tracker.create` is not set: the Jira tracker cannot create issues')
      }
      const fields = {
        project: { key: project },
        summary: title,
        issuetype: { name: creation.issueType },
        description: markdownToAdf(markdown),
        ...(parent !== undefined && { parent: { key: parent } }),
      }
      const created = await checked(await call({ method: 'POST', path, body: { fields } }), { method: 'POST', path })
      return required(await created.json(), { name: 'key', call: 'POST /issue' })
    },

    async link({ from, to }) {
      const path = '/issueLink'
      if (creation === undefined) {
        throw new Error('`adapters.tracker.create` is not set: the Jira tracker cannot link issues')
      }
      const body = { type: { name: creation.linkType }, inwardIssue: { key: from }, outwardIssue: { key: to } }
      await checked(await call({ method: 'POST', path, body }), { method: 'POST', path })
    },
  }
}

/** The response, or an error that names the call and gives Jira's answer when it is not a success. */
async function checked(
  response: Response,
  { method, path }: { method: 'GET' | 'POST'; path: string },
): Promise<Response> {
  if (!response.ok) {
    throw new Error(`Jira answered ${response.status} to ${method} ${path}: ${await response.text()}`)
  }
  return response
}

const required = (answer: unknown, wanted: { name: string; call: string }) =>
  requiredField(answer, { ...wanted, tracker: 'Jira' })

/** One field of a JSON object Jira answered, or undefined. */
function field(value: unknown, name: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, name) : undefined
}
