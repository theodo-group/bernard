import { missingOf } from '@bernard/contracts/env'
import type { NewIssue, Tracker, TrackerIssue } from '@bernard/contracts/tracker'
import { ConfigError } from '#cli/config.ts'
import { MissingVariablesError } from '#cli/trackers/missing-variables.ts'
import { openIssuesOf } from '#cli/trackers/open-issues.ts'
import { requiredField } from '#cli/trackers/required-field.ts'
import { checked, field, numberOf } from './api.ts'
import { type Board, boardProblems, readBoard, type Statuses, setFields } from './board.ts'
import { GITHUB_TRACKER_ENV, type GithubTrackerEnv } from './env.ts'

const KEY = /^#?([1-9][0-9]*)$/
const REPOSITORY = /^[^/\s]+\/[^/\s]+$/
const PROJECT = /^([^/\s]+)\/([1-9][0-9]*)$/
const DEFAULT_API_URL = 'https://api.github.com'
const OPEN_ISSUES_QUERY = `query($owner: String!, $name: String!, $first: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    issues(states: OPEN, first: $first, after: $after, orderBy: {field: UPDATED_AT, direction: DESC}) {
      pageInfo { hasNextPage endCursor }
      nodes {
        number
        title
        projectItems(first: 20) {
          nodes {
            project { id }
            fieldValues(first: 50) {
              nodes { ... on ProjectV2ItemFieldSingleSelectValue { name field { ... on ProjectV2FieldCommon { name } } } }
            }
          }
        }
      }
    }
  }
}`

const required = (answer: unknown, wanted: { name: string; call: string }) =>
  requiredField(answer, { ...wanted, tracker: 'GitHub' })

/** GitHub issues, over its REST API, and the Projects (v2) board of the issues, over its GraphQL API. */
export function createGithubTracker(
  env: GithubTrackerEnv,
  { statuses, create: creation }: { statuses: Statuses; create?: { issueType: string } | undefined },
): Tracker {
  const missing = missingOf(GITHUB_TRACKER_ENV, env).filter((name) => name !== GITHUB_TRACKER_ENV.apiUrl.name)
  if (missing.length > 0) {
    const named = missing.map((name) =>
      name === GITHUB_TRACKER_ENV.token.name ? `${name} (or sign in with gh auth login)` : name,
    )
    throw new MissingVariablesError({
      tracker: 'GitHub',
      variables: named,
      section: 'start-a-feature-from-a-github-issue',
    })
  }
  const repo = String(env.repo)
  const projectMatch = PROJECT.exec(String(env.project))
  if (!REPOSITORY.test(repo)) {
    throw new ConfigError(`GITHUB_TRACKER_REPO is \`${repo}\`: it must be \`owner/repo\``)
  }
  if (projectMatch === null) {
    throw new ConfigError(
      `GITHUB_TRACKER_PROJECT is \`${env.project}\`: it must be \`owner/number\`, such as \`acme/1\``,
    )
  }
  const [, owner = '', projectNumber = ''] = projectMatch
  const [repoOwner = '', repoName = ''] = repo.split('/')
  const apiUrl = (env.apiUrl || DEFAULT_API_URL).replace(/\/+$/, '')
  const graphqlUrl = apiUrl.endsWith('/api/v3') ? `${apiUrl.slice(0, -'/v3'.length)}/graphql` : `${apiUrl}/graphql`
  const headers = {
    authorization: `Bearer ${env.token}`,
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
    'content-type': 'application/json',
  }

  const rest = async ({
    method,
    path,
    body,
  }: {
    method: 'GET' | 'POST'
    path: string
    body?: unknown
  }): Promise<Response> =>
    fetch(`${apiUrl}/repos/${repo}${path}`, {
      method,
      headers,
      ...(body !== undefined && { body: JSON.stringify(body) }),
    })
  const restJson = async (path: string): Promise<unknown> =>
    (await checked(await rest({ method: 'GET', path }), { method: 'GET', path })).json()
  const post = async (path: string, body: unknown): Promise<unknown> =>
    (await checked(await rest({ method: 'POST', path, body }), { method: 'POST', path })).json()

  const graphql = async (query: string, variables: Record<string, unknown>): Promise<unknown> => {
    const response = await checked(
      await fetch(graphqlUrl, { method: 'POST', headers, body: JSON.stringify({ query, variables }) }),
      { method: 'POST', path: '/graphql' },
    )
    const answer = await response.json()
    const errors = field(answer, 'errors')
    if (Array.isArray(errors) && errors.length > 0) {
      throw new Error(
        `GitHub answered errors to POST /graphql: ${errors.map((error) => String(field(error, 'message'))).join('; ')}`,
      )
    }
    return field(answer, 'data')
  }

  let boardRequest: Promise<Board> | undefined
  const loadedBoard = (): Promise<Board> => {
    boardRequest ??= readBoard(graphql, { owner, number: projectNumber }).catch((error: unknown) => {
      boardRequest = undefined
      throw error
    })
    return boardRequest
  }

  const ofRepository = (issue: unknown): boolean =>
    String(field(issue, 'repository_url')).toLowerCase().endsWith(`/repos/${repo.toLowerCase()}`)

  const statusFields = [...new Set(Object.values(statuses).flatMap((mapped) => Object.keys(mapped)))]

  const statusOf = (issue: unknown, boardId: string): string | undefined => {
    const items = field(field(issue, 'projectItems'), 'nodes')
    const item = (Array.isArray(items) ? items : []).find((node) => field(field(node, 'project'), 'id') === boardId)
    const values = field(field(item, 'fieldValues'), 'nodes')
    const named = new Map(
      (Array.isArray(values) ? values : []).map((value) => [
        String(field(field(value, 'field'), 'name')),
        field(value, 'name'),
      ]),
    )
    const shown = statusFields.flatMap((name) => {
      const value = named.get(name)
      return typeof value === 'string' ? [value] : []
    })
    return shown.length > 0 ? shown.join(' · ') : undefined
  }

  const idOf = async (key: string): Promise<number> => {
    const path = `/issues/${numberOf(key)}`
    return Number(required(await restJson(path), { name: 'id', call: `GET ${path}` }))
  }

  return {
    keyOf: (value) => {
      const digits = KEY.exec(value)?.[1]
      return digits === undefined ? undefined : `#${digits}`
    },

    featureOf: (key) => `issue-${numberOf(key)}`,

    async read(key): Promise<TrackerIssue> {
      const issue = await restJson(`/issues/${numberOf(key)}`)
      if (!ofRepository(issue)) {
        throw new Error(`the issue ${key} is not an issue of ${repo}`)
      }
      return { key, title: String(field(issue, 'title') ?? ''), markdown: String(field(issue, 'body') ?? '') }
    },

    async exists(key) {
      const path = `/issues/${numberOf(key)}`
      const response = await rest({ method: 'GET', path })
      if (response.status === 404) {
        return false
      }
      const issue = await checked(response, { method: 'GET', path }).then((ok) => ok.json())
      return field(issue, 'pull_request') === undefined && ofRepository(issue)
    },

    async checkStatuses() {
      const board = await loadedBoard().catch((error: unknown) => {
        throw new ConfigError(`the tracker's project board cannot be read: ${String(error)}`)
      })
      const problems = boardProblems(board, statuses)
      if (problems.length > 0) {
        throw new ConfigError(`\`adapters.tracker.statuses\` does not match the project board: ${problems.join(', ')}`)
      }
    },

    async open() {
      const boardId = statusFields.length > 0 ? (await loadedBoard()).id : undefined
      return openIssuesOf(async ({ size, cursor }) => {
        const data = await graphql(OPEN_ISSUES_QUERY, {
          owner: repoOwner,
          name: repoName,
          first: size,
          after: cursor ?? null,
        })
        const connection = field(field(data, 'repository'), 'issues')
        const nodes = field(connection, 'nodes')
        const pageInfo = field(connection, 'pageInfo')
        return {
          issues: (Array.isArray(nodes) ? nodes : []).map((issue) => {
            const status = boardId === undefined ? undefined : statusOf(issue, boardId)
            return {
              key: `#${required(issue, { name: 'number', call: 'POST /graphql' })}`,
              title: String(field(issue, 'title') ?? ''),
              ...(status !== undefined && { status }),
            }
          }),
          cursor:
            field(pageInfo, 'hasNextPage') === true
              ? required(pageInfo, { name: 'endCursor', call: 'POST /graphql' })
              : undefined,
        }
      })
    },

    async move(key, event) {
      const mapped = statuses[event]
      if (mapped === undefined) {
        return undefined
      }
      return setFields(graphql, {
        board: await loadedBoard(),
        mapped,
        issue: { owner: repoOwner, name: repoName, number: Number(numberOf(key)) },
      })
    },

    async create({ title, markdown, parent }: NewIssue) {
      if (creation === undefined) {
        throw new Error('`adapters.tracker.create` is not set: the GitHub tracker cannot create issues')
      }
      const created = await post('/issues', { title, body: markdown, type: creation.issueType })
      const key = `#${required(created, { name: 'number', call: 'POST /issues' })}`
      if (parent !== undefined) {
        await post(`/issues/${numberOf(parent)}/sub_issues`, { sub_issue_id: field(created, 'id') }).catch(
          (error: unknown) => {
            // biome-ignore lint/suspicious/noConsole: a warning the run's trace does not carry
            console.error(`warning: ${key} is created but not a sub-issue of ${parent}: ${String(error)}`)
          },
        )
      }
      return key
    },

    async link({ from, to }) {
      await post(`/issues/${numberOf(to)}/dependencies/blocked_by`, { issue_id: await idOf(from) })
    },
  }
}
