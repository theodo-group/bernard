#!/usr/bin/env node
// A local GitHub stub for `pnpm demo:replay --tracker github`: the REST and GraphQL calls the GitHub adapter makes, on
// http://127.0.0.1:7092 (GITHUB_STUB_PORT), with a bearer token on GH_TOKEN, for the repository acme/app. It keeps its
// state in demo/.state/github/issues.json (GITHUB_STUB_STATE), so a resumed replay finds it as it was, and seeds that
// file when missing: issue 1, the expense reports feature, pull request 2, issues 3 to 5, one per work item of the
// plan, issues 6 and 7, on the board in two different statuses, and issue 8, closed. REST ids are `100000 + number`
// and node ids `I_<number>`, so a call that mixes a number up with an id fails.
// REST: GET /repos/acme/app/issues/{n} (a pull request carries a `pull_request` member; 404 for an unknown number),
// POST /repos/acme/app/issues (accepts only the type `Task`, allocates the number after the highest),
// POST .../issues/{n}/sub_issues (`sub_issue_id`: a REST id) and POST .../issues/{n}/dependencies/blocked_by
// (`issue_id`: a REST id).
// GraphQL, at /graphql: `projectV2(number: 1)` of the organization `acme` or of the user `octocat` (the other kind of
// owner answers NOT_FOUND), a board with the single-select fields `Status` and `Team progress`, and `Notes`, a text
// field; an issue's `projectItems`, `addProjectV2ItemById` and `updateProjectV2ItemFieldValue`, which read their
// variables from `input`. An item is on the board only once added: a create does not add it. A repository's `issues`
// lists its open issues, no pull request, the highest number first, `first` (1 to 100) at a time after the cursor
// `after`, each with its `projectItems`.
// GET /__issues returns `{ issues: [{ number, id, title, body, type?, closed?, pullRequest }], subIssues: [{ parent, child }],
// dependencies: [{ blocker, blocked }], items: [{ id, issue, fields, moves: [{ at, field, from, to }] }] }`: numbers
// everywhere, `fields` maps a field name to its option name, `moves` is the history of each item's moves.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const PORT = Number(process.env.GITHUB_STUB_PORT ?? 7092)
const REPO = 'acme/app'
const STATE =
  process.env.GITHUB_STUB_STATE ?? join(dirname(fileURLToPath(import.meta.url)), '../../.state/github/issues.json')
const ISSUE_TYPES = ['Task']
const ORGANIZATION = 'acme'
const USER = 'octocat'
const PROJECT_NUMBER = 1
const PROJECT_ID = 'PVT_1'
const BOARD = [
  { id: 'PVTSSF_status', name: 'Status', options: ['Todo', 'Dev team', 'Done'] },
  { id: 'PVTSSF_progress', name: 'Team progress', options: ['Not started', 'In progress', 'In review', 'Done'] },
  { id: 'PVTF_notes', name: 'Notes' },
]
const optionId = (field, name) => `${field.id}:${name.toLowerCase().replaceAll(' ', '-')}`

const { GH_TOKEN } = process.env
if (!GH_TOKEN) {
  console.error('github-stub: set GH_TOKEN')
  process.exit(2)
}

function seed() {
  const issue = (number, { title, body = null, closed = false, pullRequest = false }) => ({
    number,
    id: 100000 + number,
    title,
    body,
    ...(closed && { closed }),
    pullRequest,
  })
  const issues = [
    issue(1, {
      title: 'Expense reports',
      body: [
        'Employees declare the expenses they paid for the company, and see what they declared each month.',
        '',
        '## Use cases',
        '',
        '- **Submit an expense**: its date, category, amount and an optional label.',
        '- **See a month’s summary**: the total per category and overall.',
        '',
        'The plan is `docs/features/issue-1/plan.md`.',
      ].join('\n'),
    }),
    issue(2, { title: 'Fix the expenses typo', pullRequest: true }),
    issue(3, { title: 'Expense storage and rules' }),
    issue(4, { title: 'Submit an expense' }),
    issue(5, { title: 'Monthly summary' }),
    issue(6, { title: 'Receipt photos' }),
    issue(7, { title: 'Expense approval' }),
    issue(8, { title: 'Expense categories', closed: true }),
  ]
  const items = [
    { id: 'PVTI_1', issue: 6, fields: { Status: 'Todo', 'Team progress': 'Not started' }, moves: [] },
    { id: 'PVTI_2', issue: 7, fields: { Status: 'Dev team', 'Team progress': 'In review' }, moves: [] },
  ]
  return { issues, subIssues: [], dependencies: [], items }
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
const { issues, subIssues, dependencies, items } = state
const byNumber = (number) => issues.find((issue) => issue.number === Number(number))
const byId = (id) => issues.find((issue) => issue.id === Number(id))
const byNodeId = (nodeId) => issues.find((issue) => `I_${issue.number}` === nodeId)

function readJson({ request, send }, onBody) {
  let body = ''
  request.on('data', (chunk) => {
    body += chunk
  })
  request.on('end', () => {
    let parsed
    try {
      parsed = JSON.parse(body || '{}')
    } catch {
      return send(400, { message: 'Problems parsing JSON' })
    }
    onBody(parsed ?? {})
  })
}

const restIssue = (issue) => ({
  number: issue.number,
  id: issue.id,
  node_id: `I_${issue.number}`,
  repository_url: `https://api.github.com/repos/${REPO}`,
  title: issue.title,
  body: issue.body,
  state: issue.closed ? 'closed' : 'open',
  ...(issue.pullRequest && { pull_request: {} }),
})

function createIssue({ title, body, type }, send) {
  if (!ISSUE_TYPES.includes(type)) {
    return send(422, { message: 'Validation Failed', errors: [{ field: 'type', code: 'invalid', value: type }] })
  }
  const number = Math.max(0, ...issues.map((issue) => issue.number)) + 1
  const issue = { number, id: 100000 + number, title, body: body ?? null, type, pullRequest: false }
  issues.push(issue)
  save(state)
  send(201, restIssue(issue))
}

const RELATIONS = {
  '/sub_issues': (parent, { sub_issue_id: id }) => {
    const child = byId(id)
    return child && (() => subIssues.push({ parent: parent.number, child: child.number }))
  },
  '/dependencies/blocked_by': (blocked, { issue_id: id }) => {
    const blocker = byId(id)
    return blocker && (() => dependencies.push({ blocker: blocker.number, blocked: blocked.number }))
  },
}

function relate({ issue, relation, body }, send) {
  const store = RELATIONS[relation](issue, body)
  if (store === undefined) {
    return send(404, { message: 'Not Found' })
  }
  store()
  save(state)
  send(201, restIssue(issue))
}

const itemOf = (issue) => items.find((item) => item.issue === issue.number)
const itemNode = (item) => ({
  id: item.id,
  project: { id: PROJECT_ID },
  fieldValues: {
    nodes: BOARD.filter((field) => field.options !== undefined && item.fields[field.name] !== undefined).map(
      (field) => ({
        optionId: optionId(field, item.fields[field.name]),
        name: item.fields[field.name],
        field: { id: field.id, name: field.name },
      }),
    ),
  },
})

function project(query, { login, number }) {
  const kind = /\borganization\s*\(/.test(query) ? 'organization' : 'user'
  const owner = kind === 'organization' ? ORGANIZATION : USER
  if (login !== owner) {
    return {
      data: { [kind]: null },
      errors: [
        { type: 'NOT_FOUND', path: [kind], message: `Could not resolve to a ${kind} with the login of '${login}'.` },
      ],
    }
  }
  if (Number(number) !== PROJECT_NUMBER) {
    return {
      data: { [kind]: { projectV2: null } },
      errors: [
        {
          type: 'NOT_FOUND',
          path: [kind, 'projectV2'],
          message: `Could not resolve to a ProjectV2 with the number ${number}.`,
        },
      ],
    }
  }
  const fields = BOARD.map((field) =>
    field.options === undefined
      ? { id: field.id, name: field.name }
      : { id: field.id, name: field.name, options: field.options.map((name) => ({ id: optionId(field, name), name })) },
  )
  return { data: { [kind]: { projectV2: { id: PROJECT_ID, fields: { nodes: fields } } } } }
}

function addItem({ input }) {
  const issue = byNodeId(input.contentId)
  if (input.projectId !== PROJECT_ID || issue === undefined) {
    return {
      data: { addProjectV2ItemById: null },
      errors: [{ type: 'NOT_FOUND', message: 'Could not resolve the project or the content.' }],
    }
  }
  const item = itemOf(issue) ?? { id: `PVTI_${items.length + 1}`, issue: issue.number, fields: {}, moves: [] }
  if (!items.includes(item)) {
    items.push(item)
    save(state)
  }
  return { data: { addProjectV2ItemById: { item: { id: item.id } } } }
}

function setField({ input }) {
  const item = items.find((candidate) => candidate.id === input.itemId)
  const field = BOARD.find((candidate) => candidate.id === input.fieldId)
  const name = field?.options?.find((option) => optionId(field, option) === input.value?.singleSelectOptionId)
  if (input.projectId !== PROJECT_ID || item === undefined || name === undefined) {
    return {
      data: { updateProjectV2ItemFieldValue: null },
      errors: [{ type: 'NOT_FOUND', message: 'Could not resolve the item, the field or the option.' }],
    }
  }
  item.moves.push({
    at: new Date().toISOString(),
    field: field.name,
    from: item.fields[field.name] ?? null,
    to: name,
  })
  item.fields[field.name] = name
  save(state)
  return { data: { updateProjectV2ItemFieldValue: { projectV2Item: { id: item.id } } } }
}

function readItems(variables) {
  const issue = `${variables.owner}/${variables.name}` === REPO ? byNumber(variables.number) : undefined
  if (issue === undefined) {
    return {
      data: { repository: null },
      errors: [{ type: 'NOT_FOUND', path: ['repository'], message: 'Could not resolve to an issue.' }],
    }
  }
  const item = itemOf(issue)
  return {
    data: {
      repository: {
        issue: { id: `I_${issue.number}`, projectItems: { nodes: item === undefined ? [] : [itemNode(item)] } },
      },
    },
  }
}

function openIssues({ owner, name, first, after }) {
  if (`${owner}/${name}` !== REPO) {
    return {
      data: { repository: null },
      errors: [{ type: 'NOT_FOUND', path: ['repository'], message: 'Could not resolve to a repository.' }],
    }
  }
  if (!Number.isInteger(first) || first < 1 || first > 100) {
    return { errors: [{ message: '`first` must be between 1 and 100.' }] }
  }
  const open = issues
    .filter((issue) => !issue.pullRequest && !issue.closed)
    .sort((one, other) => other.number - one.number)
  const start = after === undefined || after === null ? 0 : Number(after)
  const end = start + first
  const nodes = open.slice(start, end).map((issue) => {
    const item = itemOf(issue)
    return {
      number: issue.number,
      title: issue.title,
      projectItems: { nodes: item === undefined ? [] : [itemNode(item)] },
    }
  })
  return {
    data: {
      repository: {
        issues: { pageInfo: { hasNextPage: end < open.length, endCursor: String(Math.min(end, open.length)) }, nodes },
      },
    },
  }
}

const OPERATIONS = [
  [/\bissues\s*\(/, openIssues],
  [/addProjectV2ItemById/, addItem],
  [/updateProjectV2ItemFieldValue/, setField],
  [/projectItems/, readItems],
  [/projectV2\s*\(/, (variables, query) => project(query, variables)],
]

function graphql({ query = '', variables = {} }) {
  const operation = OPERATIONS.find(([pattern]) => pattern.test(query))
  return operation === undefined
    ? { errors: [{ message: 'The stub does not know this query.' }] }
    : operation[1]({ input: {}, ...variables }, query)
}

function rest({ request, url }, send) {
  const [, repo, number, relation] =
    url.pathname.match(/^\/repos\/([^/]+\/[^/]+)\/issues(?:\/(\d+))?(\/sub_issues|\/dependencies\/blocked_by)?$/) ?? []
  if (repo !== REPO) {
    return send(404, { message: 'Not Found' })
  }
  if (request.method === 'POST' && number === undefined) {
    return readJson({ request, send }, (body) => createIssue(body, send))
  }
  const issue = number === undefined ? undefined : byNumber(number)
  if (issue === undefined) {
    return send(404, { message: 'Not Found' })
  }
  if (request.method === 'GET' && relation === undefined) {
    return send(200, restIssue(issue))
  }
  if (request.method === 'POST' && relation !== undefined) {
    return readJson({ request, send }, (body) => relate({ issue, relation, body }, send))
  }
  send(405, { message: 'Method not allowed' })
}

const server = createServer((request, response) => {
  const send = (status, body) => {
    response.writeHead(status, { 'content-type': 'application/json' })
    response.end(body === undefined ? undefined : JSON.stringify(body))
  }
  const url = new URL(request.url ?? '/', `http://127.0.0.1:${PORT}`)
  if (url.pathname === '/__issues') {
    return send(200, { issues, subIssues, dependencies, items })
  }
  if (request.headers.authorization !== `Bearer ${GH_TOKEN}`) {
    return send(401, { message: 'Bad credentials' })
  }

  if (request.method === 'POST' && url.pathname === '/graphql') {
    return readJson({ request, send }, (body) => send(200, graphql(body)))
  }

  rest({ request, url }, send)
})

server.listen(PORT, '127.0.0.1', () => console.log(`github-stub: ${REPO} on http://127.0.0.1:${PORT}`))
