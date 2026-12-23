import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Fakes of `gh`, `glab` and `az`, put on the PATH of a test: each logs its calls and answers from a scenario, written
 * in the forge's own words. A scenario names the forge-neutral facts, and each fake turns them into its tool's JSON:
 * the open pull requests, the reads of the checks one after the other (the last one for every read after it, `NONE`
 * for no registered check), the calls that fail, and the job logs.
 */
export interface Scenario {
  /** The open pull requests from the branch: `fork` for one from another repository, `mine: false` for a colleague's. */
  prs?: { id: number; fork?: boolean; mine?: boolean; draft?: boolean }[]
  /** GitHub: the login `gh` is signed in as, `<app>[bot]` for a GitHub App. Default: `dev`. */
  signedInAs?: string
  /** The commit a push's checks are registered for: a read of the checks of any other commit finds none. */
  commit?: string
  /** Each read of the checks, in the forge's own states. */
  reads?: ({ state: string; name: string; link?: string | null; allowFailure?: boolean; kind?: string }[] | 'NONE')[]
  /**
   * Each read of whether the pull request conflicts with its base, one after the other (the last one for every read
   * after it, `CLEAN` when absent): `CONFLICT`, `UNKNOWN` while the forge has not computed it, `CLEAN`, `BLOCKED` for
   * a pull request that cannot merge for another reason, `ABSENT` for Azure DevOps leaving the status out, `has_conflicts` for
   * GitLab's settled status with the conflict flag set. Any other word is the forge's own, given as it is.
   */
  conflicts?: string[]
  fail?: {
    list?: boolean
    create?: boolean
    createEmpty?: boolean
    edit?: boolean
    ready?: boolean
    readyIgnored?: boolean
    checks?: boolean
    conflicts?: boolean
    conflictsUnparseable?: boolean
    threads?: boolean
    signedInAs?: boolean
  }
  /** The exit code of a read of the checks that answers, as `gh` exits 8 on pending checks. */
  checksStatus?: number
  /** GitLab: the merge request's head pipeline is still the one of the commit before the push. */
  stalePipeline?: boolean
  /** GitLab: the trigger jobs of the head pipeline, which start a downstream pipeline. */
  bridges?: { state: string; name: string }[]
  /** The log of a job, by its id. */
  logs?: Record<string, string>
  /** The description of a pull request read back. */
  body?: string
  merged?: {
    id: number
    mergedAt: string
    base?: string
    threads?: FakeThread[]
  }[]
}

interface FakeThread {
  resolved?: boolean
  author?: string
  status?: string
  deleted?: boolean
  system?: string
  path?: string
  line?: number
  comments: string[]
}

export type ForgeTool = 'gh' | 'glab' | 'az'

const COMMON = `#!/usr/bin/env node
const fs = require('node:fs')
const path = require('node:path')
const dir = process.env.FAKE_FORGE
const args = process.argv.slice(2)
fs.appendFileSync(path.join(dir, 'calls.jsonl'), JSON.stringify([path.basename(process.argv[1]), ...args, ...(process.env.GITLAB_HOST ? ['GITLAB_HOST=' + process.env.GITLAB_HOST] : [])]) + '\\n')
const scenario = JSON.parse(fs.readFileSync(path.join(dir, 'scenario.json'), 'utf8'))
const fail = scenario.fail ?? {}
const die = (message) => { process.stderr.write(message + '\\n'); process.exit(1) }
const print = (value) => process.stdout.write(typeof value === 'string' ? value : JSON.stringify(value))
const flag = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1] }
const nextRead = () => {
  const counter = path.join(dir, 'reads')
  const n = fs.existsSync(counter) ? Number(fs.readFileSync(counter, 'utf8')) : 0
  fs.writeFileSync(counter, String(n + 1))
  const reads = scenario.reads ?? [[{ state: 'SUCCESS', name: 'build' }]]
  return reads[Math.min(n, reads.length - 1)]
}
const nextConflict = (words) => {
  if (fail.conflicts) die('connection reset')
  if (fail.conflictsUnparseable) { process.stdout.write('not json'); process.exit(0) }
  const counter = path.join(dir, 'conflict-reads')
  const n = fs.existsSync(counter) ? Number(fs.readFileSync(counter, 'utf8')) : 0
  fs.writeFileSync(counter, String(n + 1))
  const reads = scenario.conflicts ?? ['CLEAN']
  const word = reads[Math.min(n, reads.length - 1)]
  return { word, native: words[word] ?? word }
}
const onlyForCommit = (sha, read) => scenario.commit === undefined || scenario.commit === sha ? read() : 'NONE'
const prs = scenario.prs ?? []
const readyLog = path.join(dir, 'ready.jsonl')
const madeReady = () => fs.existsSync(readyLog) ? fs.readFileSync(readyLog, 'utf8').split('\\n').filter(Boolean).map(Number) : []
const makeReady = (id) => {
  if (fail.ready) die('ready refused')
  if (!fail.readyIgnored) fs.appendFileSync(readyLog, id + '\\n')
}
const isDraft = (id) => prs.some((pr) => pr.id === id && pr.draft) && !madeReady().includes(id)
const mergedInto = (base) => (scenario.merged ?? []).filter((pr) => (pr.base ?? 'main') === base)
const mergedPr = (id) => scenario.merged.find((pr) => pr.id === id)
`

/** \`gh\`: \`pr list\`, \`pr create\`, \`pr edit\`, \`pr ready\`, \`pr view\`, \`pr checks\`, \`api\` check runs, \`run view --log-failed\`. */
const GH = `${COMMON}
const cmd = args.slice(0, 2).join(' ')
const login = scenario.signedInAs ?? 'dev'
if (cmd === 'pr list' && flag('--state') === 'merged') {
  const since = new Date(/^merged:>=(.*)$/.exec(flag('--search'))[1])
  print(mergedInto(flag('--base')).filter((pr) => new Date(pr.mergedAt) >= since).map((pr) => ({ number: pr.id, url: 'https://github.test/o/r/pull/' + pr.id })).slice(0, Number(flag('--limit') ?? 30)))
} else if (cmd === 'repo view') {
  print({ url: 'https://github.test/o/r' })
} else if (cmd === 'api graphql' && args.some((a) => a.includes('viewer'))) {
  if (fail.signedInAs) die('HTTP 401: Bad credentials')
  print({ data: { viewer: { login } } })
} else if (cmd === 'api graphql') {
  if (fail.threads) die('GraphQL: something went wrong')
  const number = Number(args.find((a) => a.startsWith('number=')).slice('number='.length))
  const pages = (mergedPr(number).threads ?? []).map((t) => ({ data: { repository: { pullRequest: { reviewThreads: {
    nodes: [{ isResolved: !!t.resolved, path: t.path ?? 'README.md', line: t.line ?? null, comments: { nodes: t.comments.map((body) => ({ body, authorAssociation: t.author ?? 'MEMBER' })) } }],
  } } } } }))
  print(pages)
} else if (cmd === 'pr list') {
  if (fail.list) die('api error')
  print(prs.filter((pr) => pr.mine !== false).map((pr) => ({ number: pr.id, url: 'https://github.test/o/r/pull/' + pr.id, isCrossRepository: !!pr.fork, isDraft: isDraft(pr.id) })))
} else if (cmd === 'pr create') {
  if (fail.create) die('No commits between')
  if (login.endsWith('[bot]') && args.includes('--assignee')) die('could not assign user: ' + login + ' not found')
  if (!fail.createEmpty) print('https://github.test/o/r/pull/7\\n')
} else if (cmd === 'pr edit') {
  if (fail.edit) die('edit refused')
} else if (cmd === 'pr ready') {
  makeReady(Number(args[2]))
} else if (cmd === 'pr view') {
  if (args.includes('mergeable')) print({ mergeable: nextConflict({ CONFLICT: 'CONFLICTING', UNKNOWN: 'UNKNOWN', CLEAN: 'MERGEABLE', BLOCKED: 'BLOCKED' }).native })
  else print({ body: scenario.body ?? '' })
} else if (cmd === 'pr checks') {
  if (fail.checks) die('connection reset')
  const read = nextRead()
  if (read === 'NONE') die("no checks reported on the 'ticket/1' branch")
  print(read.map((c) => ({ name: c.name, state: c.state, link: c.link === undefined ? 'https://github.test/o/r/actions/runs/42/job/43' : c.link })))
  process.exit(scenario.checksStatus ?? 0)
} else if (args[0] === 'api' && /\\/check-runs/.test(args[1])) {
  if (fail.checks) die('connection reset')
  const read = onlyForCommit(/\\/commits\\/([^/]+)\\//.exec(args[1])[1], nextRead)
  const link = (c) => c.link === undefined ? 'https://github.test/o/r/actions/runs/42/job/43' : c.link
  print({ check_runs: read === 'NONE' ? [] : read.map((c) => c.state === 'IN_PROGRESS'
    ? { name: c.name, status: 'in_progress', conclusion: null, html_url: link(c) }
    : { name: c.name, status: 'completed', conclusion: c.state.toLowerCase(), html_url: link(c) }) })
} else if (cmd === 'run view') {
  print((scenario.logs ?? {})[args[2]] ?? die('no run ' + args[2]))
} else die('unexpected gh ' + args.join(' '))
`

/** \`glab mr update --ready\`, and \`glab api\` on the merge requests, pipelines and jobs of the project of the remote. */
const GLAB = `${COMMON}
const method = flag('-X') ?? 'GET'
const endpoint = args.find((a, i) => i > 0 && !a.startsWith('-') && !['-X', '-f'].includes(args[i - 1]))
const fields = Object.fromEntries(args.flatMap((a, i) => args[i - 1] === '-f' ? [[a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]] : []))
const mr = (iid) => ({ iid, description: scenario.body ?? null, web_url: 'https://gitlab.test/g/p/-/merge_requests/' + iid, project_id: 1, source_project_id: 1, draft: isDraft(iid), sha: 'new', head_pipeline: { id: 900 + iid, sha: scenario.stalePipeline ? 'old' : 'new' } })
const page = () => Number(new URLSearchParams(endpoint.split('?')[1] ?? '').get('page') ?? 1)
if (args.slice(0, 2).join(' ') === 'mr update' && args.includes('--ready')) makeReady(Number(args[2]))
else if (endpoint === 'user') print({ id: 5, username: 'dev' })
else if (method === 'GET' && /^projects\\/:id\\/merge_requests\\?state=merged/.test(endpoint)) {
  print(mergedInto(new URLSearchParams(endpoint.split('?')[1]).get('target_branch')).map((m) => ({ iid: m.id, web_url: mr(m.id).web_url, merged_at: m.mergedAt })).slice((page() - 1) * 100, page() * 100))
} else if (method === 'GET' && /^projects\\/:id\\/merge_requests\\/\\d+\\/discussions/.test(endpoint)) {
  if (fail.threads) die('500 Internal Server Error')
  const threads = mergedPr(Number(endpoint.split('/')[3])).threads ?? []
  print([{ notes: [{ body: 'merged', resolvable: false }] }, ...threads.map((t) => ({ notes: t.comments.map((body) => ({
    body, resolvable: true, resolved: !!t.resolved, position: t.path === undefined ? null : { new_path: t.path, new_line: t.line ?? null },
  })) }))])
} else if (method === 'GET' && /^projects\\/:id\\/merge_requests\\?/.test(endpoint)) {
  if (fail.list) die('api error')
  print(prs.filter((pr) => pr.mine !== false).map((pr) => ({ ...mr(pr.id), source_project_id: pr.fork ? 2 : 1 })))
} else if (method === 'POST' && endpoint === 'projects/:id/merge_requests') {
  if (fail.create) die('409 Conflict: No commits between')
  print(fail.createEmpty ? {} : mr(7))
} else if (method === 'PUT' && /^projects\\/:id\\/merge_requests\\/\\d+$/.test(endpoint)) {
  if (fail.edit) die('edit refused')
  print(mr(Number(endpoint.split('/').pop())))
} else if (method === 'GET' && /^projects\\/:id\\/merge_requests\\/\\d+\\?with_merge_status_recheck=true$/.test(endpoint)) {
  const { word, native } = nextConflict({ CONFLICT: 'conflict', UNKNOWN: 'checking', CLEAN: 'mergeable', BLOCKED: 'not_approved', has_conflicts: 'mergeable' })
  print({ detailed_merge_status: native, has_conflicts: word === 'has_conflicts' })
} else if (method === 'GET' && /^projects\\/:id\\/merge_requests\\/\\d+$/.test(endpoint)) {
  if (fail.checks) die('connection reset')
  const read = nextRead()
  fs.writeFileSync(path.join(dir, 'read.json'), JSON.stringify(read))
  print(read === 'NONE' ? { ...mr(Number(endpoint.split('/').pop())), head_pipeline: null } : mr(Number(endpoint.split('/').pop())))
} else if (method === 'GET' && /^projects\\/:id\\/pipelines\\?/.test(endpoint)) {
  if (fail.checks) die('connection reset')
  const read = onlyForCommit(new URLSearchParams(endpoint.split('?')[1]).get('sha'), nextRead)
  fs.writeFileSync(path.join(dir, 'read.json'), JSON.stringify(read))
  print(read === 'NONE' ? [] : [{ id: 901 }])
} else if (method === 'GET' && /^projects\\/:id\\/pipelines\\/\\d+\\/jobs/.test(endpoint)) {
  const read = JSON.parse(fs.readFileSync(path.join(dir, 'read.json'), 'utf8'))
  const jobs = read.map((c, i) => ({ id: 300 + i, name: c.name, status: c.state, allow_failure: !!c.allowFailure, web_url: c.link === undefined ? 'https://gitlab.test/g/p/-/jobs/' + (300 + i) : c.link }))
  print(jobs.slice((page() - 1) * 100, page() * 100))
} else if (method === 'GET' && /^projects\\/:id\\/pipelines\\/\\d+\\/bridges/.test(endpoint)) {
  const bridges = (scenario.bridges ?? []).map((c, i) => ({ id: 800 + i, name: c.name, status: c.state, allow_failure: false, web_url: 'https://gitlab.test/g/p/-/pipelines/' + (800 + i) }))
  print(bridges.slice((page() - 1) * 100, page() * 100))
} else if (method === 'GET' && /^projects\\/:id\\/jobs\\/\\d+\\/trace$/.test(endpoint)) {
  print((scenario.logs ?? {})[endpoint.split('/')[3]] ?? die('404 Not found'))
} else die('unexpected glab ' + args.join(' '))
`

/** \`az\`: \`repos pr\` \`list\`, \`create\`, \`update\`, \`show\`, \`policy list\`, and \`pipelines runs list\`, newest run first. */
const AZ = `${COMMON}
const cmd = args.slice(0, 3).join(' ')
const pr = (id) => ({ pullRequestId: id, isDraft: isDraft(id), repository: { webUrl: 'https://dev.azure.test/org/proj/_git/repo' }, createdBy: { uniqueName: 'dev@example.test' } })
if (args.slice(0, 3).join(' ') === 'account show --query') print('"dev@example.test"')
else if (cmd === 'repos pr list' && flag('--status') === 'completed') {
  const skip = Number(flag('--skip'))
  print(mergedInto(flag('--target-branch')).slice(skip, skip + Number(flag('--top'))).map((p) => ({
    ...pr(p.id), closedDate: p.mergedAt, repository: { id: 'repo-id', webUrl: pr(p.id).repository.webUrl, project: { id: 'proj-id' } },
  })))
} else if (cmd === 'devops invoke --area') {
  if (fail.threads) die('TF400813: not authorized')
  const id = Number(args.find((a) => a.startsWith('pullRequestId=')).slice('pullRequestId='.length))
  print({ value: [
    { status: null, comments: [{ content: 'voted 10', commentType: 'system' }] },
    ...(mergedPr(id).threads ?? []).map((t) => ({
      status: t.status ?? (t.resolved ? 'fixed' : 'active'),
      isDeleted: !!t.deleted,
      threadContext: t.path === undefined ? null : { filePath: '/' + t.path, rightFileStart: t.line === undefined ? null : { line: t.line } },
      comments: [...t.comments.map((content) => ({ content, commentType: 'text' })), ...(t.system ? [{ content: t.system, commentType: 'system' }] : [])],
    })),
  ] })
} else if (cmd === 'repos pr list') {
  if (fail.list) die('api error')
  print(prs.filter((p) => !p.fork && p.mine !== false).map((p) => pr(p.id)))
} else if (cmd === 'repos pr create') {
  if (fail.create) die('TF401179: no commits between')
  print(fail.createEmpty ? '' : pr(7))
} else if (cmd === 'repos pr update' && flag('--draft') === 'false') {
  makeReady(Number(flag('--id')))
  print(pr(Number(flag('--id'))))
} else if (cmd === 'repos pr update') {
  if (fail.edit) die('edit refused')
  print(pr(Number(flag('--id'))))
} else if (cmd === 'repos pr show') {
  if (flag('--query') === 'mergeStatus') {
    const { word, native } = nextConflict({ CONFLICT: 'conflicts', UNKNOWN: 'queued', CLEAN: 'succeeded', BLOCKED: 'rejectedByPolicy' })
    if (word !== 'ABSENT') print(JSON.stringify(native))
  }
  else print({ ...pr(Number(flag('--id'))), description: scenario.body ?? '' })
} else if (cmd === 'pipelines runs list') {
  if (fail.checks) die('connection reset')
  const read = onlyForCommit(/sourceVersion=='([^']+)'/.exec(flag('--query'))[1], nextRead)
  print(read === 'NONE' ? [] : read.map((c, i) => ({
    status: ['approved', 'rejected', 'broken'].includes(c.state) ? 'completed' : 'inProgress',
    result: c.state === 'approved' ? 'succeeded' : ['rejected', 'broken'].includes(c.state) ? 'failed' : null,
    name: c.name,
    link: 'https://dev.azure.test/org/proj/_build/results?buildId=' + (500 + i),
  })))
} else if (cmd === 'repos pr policy') {
  if (fail.checks) die('connection reset')
  const read = nextRead()
  print(read === 'NONE' ? [] : read.map((c, i) => ({
    status: c.state,
    configuration: { type: { id: c.kind === 'reviewers' ? 'fa4e907d-c16b-4a4c-9dfa-4906e5d171dd' : '0609b952-1397-4640-95ec-e00a01b2c241', displayName: c.kind === 'reviewers' ? 'Minimum number of reviewers' : 'Build' }, settings: { displayName: c.name } },
    context: { buildId: 500 + i },
  })))
} else die('unexpected az ' + args.join(' '))
`

const SCRIPTS: Record<ForgeTool, string> = { gh: GH, glab: GLAB, az: AZ }

/** Installs the fake of the tool in `bin`, answering from `state`. */
export function installFake(tool: ForgeTool, { bin, state }: { bin: string; state: string }): void {
  mkdirSync(bin, { recursive: true })
  mkdirSync(state, { recursive: true })
  writeFileSync(join(bin, tool), SCRIPTS[tool])
  chmodSync(join(bin, tool), 0o755)
  writeFileSync(join(state, 'calls.jsonl'), '')
  writeScenario(state, {})
}

export function writeScenario(state: string, scenario: Scenario): void {
  writeFileSync(join(state, 'scenario.json'), JSON.stringify(scenario))
}

/** The calls the fake received, each as its argv with the tool first. */
export function calls(state: string): string[][] {
  return readFileSync(join(state, 'calls.jsonl'), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line): string[] => JSON.parse(line))
}

export function conflictReadCount(state: string): number {
  return Number(readFileSync(join(state, 'conflict-reads'), 'utf8'))
}

export function readCount(state: string): number {
  return Number(readFileSync(join(state, 'reads'), 'utf8'))
}

export function madeReady(state: string): number[] {
  const log = join(state, 'ready.jsonl')
  return existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map(Number) : []
}
