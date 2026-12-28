#!/usr/bin/env node
// A local Jira Cloud stub for `pnpm demo:replay --tracker jira`: the eight REST v3 calls the Jira adapter makes, on
// http://127.0.0.1:7091 (JIRA_STUB_PORT), with Basic auth on JIRA_EMAIL and JIRA_API_TOKEN. It keeps its issues and
// links in demo/.state/jira/issues.json (JIRA_STUB_STATE), so a resumed replay finds them as they were, and seeds
// project EXP when that file is missing: EXP-1, the expense reports feature, EXP-2 to EXP-4, one per work item of
// the plan, EXP-5 and EXP-6, in progress and in review, and EXP-7, done. POST /issue creates the next key after the
// highest, so EXP-8 first, and POST /issueLink stores `{ type, from, to }`: `from` is the adapter's inwardIssue, `to`
// its outwardIssue. POST /search/jql answers the issues of the project its JQL names, without the done ones when it
// says `statusCategory != Done`, the highest key first, `maxResults` at a time after `nextPageToken`.
// GET /__issues returns the issues, with the history of their moves, and the links, for the replay's end.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const PORT = Number(process.env.JIRA_STUB_PORT ?? 7091)
const PROJECT = 'EXP'
const STATE =
  process.env.JIRA_STUB_STATE ?? join(dirname(fileURLToPath(import.meta.url)), '../../.state/jira/issues.json')
const ISSUE_TYPES = ['Task']
// The workflow: each status is reachable from any other. `Archived` is a status of the site, but no transition of
// the project's workflow leads to it: a map that names it fails at startup.
const WORKFLOW = ['To Do', 'In Progress', 'In Review', 'Blocked', 'Done']

const { JIRA_EMAIL, JIRA_API_TOKEN } = process.env
if (!JIRA_EMAIL || !JIRA_API_TOKEN) {
  console.error('jira-stub: set JIRA_EMAIL and JIRA_API_TOKEN')
  process.exit(2)
}
const AUTH = `Basic ${Buffer.from(`${JIRA_EMAIL}:${JIRA_API_TOKEN}`).toString('base64')}`

const text = (value, ...marks) => ({ type: 'text', text: value, ...(marks.length > 0 && { marks }) })
const paragraph = (...content) => ({ type: 'paragraph', content })
const listItem = (...content) => ({ type: 'listItem', content: [paragraph(...content)] })

function seed() {
  const issue = (key, { summary, description, status = 'To Do' }) => ({ key, summary, description, status, moves: [] })
  const issues = {
    'EXP-1': issue('EXP-1', {
      summary: 'Expense reports',
      description: {
        type: 'doc',
        version: 1,
        content: [
          paragraph(
            text('Employees declare the expenses they paid for the company, and see what they declared each month.'),
          ),
          { type: 'heading', attrs: { level: 2 }, content: [text('Use cases')] },
          {
            type: 'bulletList',
            content: [
              listItem(
                text('Submit an expense', { type: 'strong' }),
                text(': its date, category, amount and an optional label.'),
              ),
              listItem(
                text('See a month’s summary', { type: 'strong' }),
                text(': the total per category and overall.'),
              ),
            ],
          },
          paragraph(text('The plan is '), text('docs/features/exp-1/plan.md', { type: 'code' }), text('.')),
        ],
      },
    }),
    'EXP-2': issue('EXP-2', { summary: 'Expense storage and rules' }),
    'EXP-3': issue('EXP-3', { summary: 'Submit an expense' }),
    'EXP-4': issue('EXP-4', { summary: 'Monthly summary' }),
    'EXP-5': issue('EXP-5', { summary: 'Receipt photos', status: 'In Progress' }),
    'EXP-6': issue('EXP-6', { summary: 'Expense approval', status: 'In Review' }),
    'EXP-7': issue('EXP-7', { summary: 'Expense categories', status: 'Done' }),
  }
  return { issues, links: [] }
}

function load() {
  try {
    return JSON.parse(readFileSync(STATE, 'utf8'))
  } catch {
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
const { issues, links } = state
const numberOf = (key) => Number(key.split('-')[1])
const nextKey = () => `${PROJECT}-${Math.max(0, ...Object.keys(issues).map(numberOf)) + 1}`

function readJson(request, onBody) {
  let body = ''
  request.on('data', (chunk) => {
    body += chunk
  })
  request.on('end', () => onBody(JSON.parse(body || '{}')))
}

function createIssue({ fields = {} }, send) {
  const { project, issuetype, parent, summary, description } = fields
  const errors = {}
  if (project?.key !== PROJECT) {
    errors.project = `project '${project?.key}' is not valid`
  }
  if (!ISSUE_TYPES.includes(issuetype?.name)) {
    errors.issuetype = `issue type '${issuetype?.name}' is not valid`
  }
  if (parent !== undefined && issues[parent.key] === undefined) {
    errors.parent = `parent '${parent.key}' does not exist`
  }
  if (Object.keys(errors).length > 0) {
    return send(400, { errorMessages: [], errors })
  }
  const key = nextKey()
  issues[key] = { key, summary, description, parent: parent?.key, status: 'To Do', moves: [] }
  save(state)
  send(201, { id: key.split('-')[1], key })
}

function search({ jql = '', maxResults = 50, nextPageToken }, send) {
  const [, project] = jql.match(/\bproject\s*=\s*"?([^"\s]+)"?/) ?? []
  if (project !== PROJECT) {
    return send(400, { errorMessages: [`The value '${project}' does not exist for the field 'project'.`] })
  }
  const notDone = /\bstatusCategory\s*!=\s*Done\b/.test(jql)
  const found = Object.values(issues)
    .filter((issue) => !notDone || issue.status !== 'Done')
    .sort((one, other) => numberOf(other.key) - numberOf(one.key))
  const start = nextPageToken === undefined ? 0 : Number(nextPageToken)
  const end = start + maxResults
  const isLast = end >= found.length
  send(200, {
    issues: found
      .slice(start, end)
      .map((issue) => ({ key: issue.key, fields: { summary: issue.summary, status: { name: issue.status } } })),
    isLast,
    ...(!isLast && { nextPageToken: String(end) }),
  })
}

function linkIssues({ type, inwardIssue, outwardIssue }, send) {
  if (!type?.name || issues[inwardIssue?.key] === undefined || issues[outwardIssue?.key] === undefined) {
    return send(404, { errorMessages: ['Issue link type or issue does not exist.'] })
  }
  links.push({ type: type.name, from: inwardIssue.key, to: outwardIssue.key })
  save(state)
  send(201)
}

const server = createServer((request, response) => {
  const send = (status, body) => {
    response.writeHead(status, { 'content-type': 'application/json' })
    response.end(body === undefined ? undefined : JSON.stringify(body))
  }
  const url = new URL(request.url ?? '/', `http://127.0.0.1:${PORT}`)
  if (url.pathname === '/__issues') {
    return send(200, { issues: Object.values(issues), links })
  }
  if (request.headers.authorization !== AUTH) {
    return send(401, { errorMessages: ['You are not authenticated.'] })
  }

  if (request.method === 'GET' && url.pathname === `/rest/api/3/project/${PROJECT}/statuses`) {
    return send(200, [
      { id: '10001', name: 'Task', statuses: WORKFLOW.map((name, id) => ({ id: String(id + 1), name })) },
    ])
  }

  const posts = {
    '/rest/api/3/issue': createIssue,
    '/rest/api/3/issueLink': linkIssues,
    '/rest/api/3/search/jql': search,
  }
  if (request.method === 'POST' && posts[url.pathname] !== undefined) {
    return readJson(request, (body) => posts[url.pathname](body, send))
  }

  const [, key, transitions] = url.pathname.match(/^\/rest\/api\/3\/issue\/([^/]+)(\/transitions)?$/) ?? []
  const issue = issues[key]
  if (issue === undefined) {
    return send(404, { errorMessages: ['Issue does not exist or you do not have permission to see it.'] })
  }

  if (request.method === 'GET' && transitions === undefined) {
    return send(200, {
      key,
      fields: {
        summary: issue.summary,
        description: issue.description ?? null,
        project: { key: PROJECT },
        status: { name: issue.status },
      },
    })
  }
  const targets = WORKFLOW.filter((name) => name !== issue.status)
  const transitionId = (name) => String(WORKFLOW.indexOf(name) + 11)
  if (request.method === 'GET') {
    return send(200, { transitions: targets.map((name) => ({ id: transitionId(name), name, to: { name } })) })
  }
  if (request.method !== 'POST') {
    return send(405, { errorMessages: ['Method not allowed.'] })
  }

  readJson(request, (body) => {
    const id = body.transition?.id
    const target = targets.find((name) => transitionId(name) === id)
    if (target === undefined) {
      return send(400, { errorMessages: [`Transition id '${id}' is not valid for this issue.`] })
    }
    issue.moves.push({ at: new Date().toISOString(), from: issue.status, to: target })
    issue.status = target
    save(state)
    send(204)
  })
})

server.listen(PORT, '127.0.0.1', () => console.log(`jira-stub: project ${PROJECT} on http://127.0.0.1:${PORT}`))
