import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, vi } from 'vitest'

export const bin = fileURLToPath(new URL('../../../../dist/bin.mjs', import.meta.url))
export const VERSION: string = JSON.parse(
  readFileSync(new URL('../../../../package.json', import.meta.url), 'utf8'),
).version

export function factory(...args: string[]) {
  return spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8' })
}

/** A project with an overlay and no lock. */
export function project() {
  const cwd = mkdtempSync(join(tmpdir(), 'factory-project-'))
  mkdirSync(join(cwd, '.factory'))
  writeFileSync(
    join(cwd, '.factory/factory.config.ts'),
    // One core step is enough here.
    `export default { harness: 'claude-code', project: { name: 'Acme' }, adapters: { forge: { type: 'github' } }, defaultPipeline: 'main', skills: { plan: { description: 'Plans the feature.', prompt: 'Plan.' } } }\n`,
  )
  writeFileSync(
    join(cwd, '.factory/pipelines.ts'),
    `export default { pipelines: { main: { upstream: { start: 'plan', steps: { plan: { interactive: true, onPass: 'tickets' }, tickets: { prompt: 'Cut the tickets.', onPass: 'DELIVER' } } }, downstream: { start: 'report', steps: { report: { prompt: 'Report.', onPass: 'DONE' } } }, delivery: { graphs: { ticket: { start: 'implement', steps: { implement: { prompt: 'Implement.', onPass: 'report' }, report: { prompt: 'Report.', onPass: 'DONE' } } } } } } } }\n`,
  )
  return cwd
}

/** A project on a self-managed GitLab. */
export function gitlabProject() {
  const cwd = mkdtempSync(join(tmpdir(), 'factory-gitlab-'))
  mkdirSync(join(cwd, '.factory'))
  writeFileSync(
    join(cwd, '.factory/factory.config.ts'),
    `export default { harness: 'claude-code', project: { name: 'Acme' }, adapters: { forge: { type: 'gitlab', host: 'gitlab.example.test' } } }\n`,
  )
  return cwd
}

/** A project with no lock and a hand-written file at a path sync generates. */
export function projectWithHandWrittenHook() {
  const cwd = project()
  mkdirSync(join(cwd, '.claude/hooks'), { recursive: true })
  writeFileSync(join(cwd, '.claude/hooks/sync-factory.sh'), 'hand made')
  return cwd
}

const MANUAL_PIPELINE = `{ upstream: { start: 'plan', steps: { plan: { interactive: true, onPass: 'tickets' }, tickets: { prompt: 'tickets', onPass: 'DELIVER' } } }, downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } }, delivery: { graphs: { ticket: { start: 'implement', steps: { implement: { prompt: 'implement', onPass: 'report' }, report: { prompt: 'report', onPass: 'DONE' } } } } } }`

const OTHER_PIPELINE = MANUAL_PIPELINE.replaceAll('plan', 'triage')

/**
 * A git project on `main` whose tracker is Jira, and whose one upstream step is interactive: a run started on it
 * records its start line, then stalls on the step, without opening a session.
 */
export function jiraGitProject(defaultPipeline: string | null = 'main', records?: string) {
  return trackerGitProject({ tracker: "{ type: 'jira', statuses: { done: 'Done' } }", defaultPipeline, records })
}

/** The same project with a GitHub tracker, whose `inReview` event sets two fields of the board. */
export function githubGitProject() {
  return trackerGitProject({
    tracker: "{ type: 'github', statuses: { inReview: { Status: 'Dev team', 'Team progress': 'In progress' } } }",
    defaultPipeline: 'main',
  })
}

/** The same project with an Asana tracker, whose `inReview` event moves a task to the section `Review`. */
export function asanaGitProject() {
  return trackerGitProject({
    tracker: "{ type: 'asana', statuses: { inReview: { section: 'Review' } } }",
    defaultPipeline: 'main',
  })
}

function trackerGitProject({
  tracker,
  defaultPipeline,
  records,
}: {
  tracker: string
  defaultPipeline: string | null
  records?: string | undefined
}) {
  const cwd = mkdtempSync(join(tmpdir(), 'factory-tracker-git-'))
  mkdirSync(join(cwd, '.factory'))
  writeFileSync(
    join(cwd, '.factory/factory.config.ts'),
    `export default { harness: 'copilot', project: { name: 'Acme' }, adapters: { forge: { type: 'github' }, runner: { type: 'local' }, tracker: ${tracker}${records === undefined ? '' : `, records: ${records}`} }${defaultPipeline === null ? '' : `, defaultPipeline: '${defaultPipeline}'`}, skills: { plan: { description: 'Plans.', prompt: 'Plan.' }, triage: { description: 'Triages.', prompt: 'Triage.' } } }\n`,
  )
  writeFileSync(
    join(cwd, '.factory/pipelines.ts'),
    `export default { pipelines: { main: ${MANUAL_PIPELINE}, other: ${OTHER_PIPELINE} } }\n`,
  )
  writeFileSync(join(cwd, '.gitignore'), 'tmp/\n')
  const git = (...args: string[]) => spawnSync('git', args, { cwd, encoding: 'utf8' })
  git('init', '-q', '-b', 'main')
  // The run commits its records in this repository: a machine without a git identity, such as the CI, needs one here.
  git('config', 'user.name', 'Bernard')
  git('config', 'user.email', 'bernard@example.com')
  git('add', '-A')
  git('commit', '-q', '-m', 'init')
  return cwd
}

/** An issue of the Jira stub: its summary, and its description in ADF. */
interface StubIssue {
  key: string
  summary: string
  description: unknown
}

// The run says where it is followed as it opens: its record is written once its trace holds the `run.pipeline` line.
async function untilTraced(cwd: string, { line, count = 1 }: { line: string; count?: number }) {
  const runs = join(cwd, 'tmp/factory/runs')
  await vi.waitFor(
    () => {
      const traces = existsSync(runs) ? readdirSync(runs).map((run) => join(runs, run, 'events.jsonl')) : []
      expect(traces.filter((trace) => existsSync(trace) && readFileSync(trace, 'utf8').includes(line))).toHaveLength(
        count,
      )
    },
    { timeout: 20_000, interval: 50 },
  )
}

/**
 * Runs `bernard run <key>` on a project against a Jira whose project `DATA` reaches `To Do` and `Done`, and
 * holds `issue`, if any. The child runs on its own, so that the stub in this process answers it. With `until`, the
 * child is stopped once its output says it and its trace holds its start line.
 */
export async function runOnJira(
  cwd: string,
  {
    key,
    issue,
    machine = {},
    token = 't',
    until,
    args = [],
    command = 'run',
  }: {
    key: string
    issue?: StubIssue
    machine?: Record<string, string>
    token?: string
    until?: string
    args?: string[]
    command?: 'run' | 'resume'
  },
) {
  const server = createServer((request, response) => {
    const json = { 'content-type': 'application/json' }
    if (request.url === '/rest/api/3/project/DATA/statuses') {
      response.writeHead(200, json)
      response.end(JSON.stringify([{ name: 'Task', statuses: [{ name: 'To Do' }, { name: 'Done' }] }]))
    } else if (issue !== undefined && request.url?.startsWith(`/rest/api/3/issue/${issue.key}?`)) {
      response.writeHead(200, json)
      response.end(
        JSON.stringify({
          fields: { project: { key: 'DATA' }, summary: issue.summary, description: issue.description },
        }),
      )
    } else {
      response.writeHead(404, json)
      response.end(JSON.stringify({ errorMessages: ['Issue does not exist'] }))
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (address === null || typeof address === 'string') {
    throw new Error('the stub listens on no port')
  }
  const { port } = address
  const env = {
    ...machine,
    JIRA_BASE_URL: `http://127.0.0.1:${port}`,
    JIRA_EMAIL: 'a@b.c',
    JIRA_API_TOKEN: token,
    JIRA_PROJECT: 'DATA',
  }
  try {
    return await new Promise<{ status: number | null; stderr: string }>((resolve, reject) => {
      const child = spawn(process.execPath, [bin, command, key, '--foreground', '--cwd', cwd, ...args], { env })
      let stderr = ''
      child.stderr.on('data', (chunk) => {
        stderr += chunk
      })
      child.stdout.on('data', (chunk) => {
        if (until !== undefined && String(chunk).includes(until)) {
          void untilTraced(cwd, { line: '"run.pipeline"', count: command === 'resume' ? 2 : 1 }).then(() =>
            child.kill(),
          )
        }
      })
      child.on('error', reject)
      child.on('close', (status) => resolve({ status, stderr }))
    })
  } finally {
    server.close()
  }
}

/** A task of the Asana stub: its name, its `html_notes`, and the gids of its projects. */
interface StubTask {
  gid: string
  name: string
  htmlNotes: string
  projects: string[]
}

/**
 * Runs `bernard run <key>` on a project against an Asana whose project `ASANA_PROJECT` has the sections `In progress`
 * and `Review`, and holds `task`. The child runs on its own, so that the stub in this process answers it. With
 * `until`, the child is stopped once its output says it and its trace holds its start line. Returns the calls that
 * changed a task.
 */
export async function runOnAsana(
  cwd: string,
  {
    key,
    task,
    machine,
    project,
    token = 't',
    until,
  }: { key: string; task: StubTask; machine: Record<string, string>; project: string; token?: string; until?: string },
) {
  const writes: { method: string; url: string; body: unknown }[] = []
  const reads: Record<string, unknown> = {
    [`/projects/${project}/sections?opt_fields=name`]: [
      { gid: '301', name: 'In progress' },
      { gid: '302', name: 'Review' },
    ],
    [`/projects/${project}/custom_field_settings?opt_fields=custom_field.gid,custom_field.name,custom_field.resource_subtype,custom_field.enum_options.gid,custom_field.enum_options.name`]:
      [],
    [`/tasks/${task.gid}?opt_fields=projects.gid`]: { projects: task.projects.map((gid) => ({ gid })) },
    [`/tasks/${task.gid}?opt_fields=name,html_notes,projects.gid`]: {
      name: task.name,
      html_notes: task.htmlNotes,
      projects: task.projects.map((gid) => ({ gid })),
    },
    [`/tasks/${task.gid}?opt_fields=memberships.project.gid`]: {
      memberships: task.projects.map((gid) => ({ project: { gid } })),
    },
  }
  const answer = ({
    method = '',
    url = '',
    authorization,
  }: {
    method: string | undefined
    url: string | undefined
    authorization: string | undefined
  }) => {
    if (authorization !== `Bearer ${token}`) {
      return { status: 401, body: { errors: [{ message: 'Not Authorized' }] } }
    }
    const found = method === 'GET' ? reads[url] : {}
    return found === undefined
      ? { status: 404, body: { errors: [{ message: 'Not Found' }] } }
      : { status: 200, body: { data: found } }
  }
  const server = createServer((request, response) => {
    let raw = ''
    request.on('data', (chunk) => {
      raw += chunk
    })
    request.on('end', () => {
      const { method, url, headers } = request
      const { status, body } = answer({ method, url, authorization: headers.authorization })
      if (status === 200 && method !== 'GET') {
        writes.push({ method: method ?? '', url: url ?? '', body: JSON.parse(raw || '{}') })
      }
      response.writeHead(status, { 'content-type': 'application/json' })
      response.end(JSON.stringify(body))
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (address === null || typeof address === 'string') {
    throw new Error('the stub listens on no port')
  }
  const env = { ...machine, ASANA_API_URL: `http://127.0.0.1:${address.port}` }
  try {
    const result = await new Promise<{ status: number | null; stderr: string }>((resolve, reject) => {
      const child = spawn(process.execPath, [bin, 'run', key, '--foreground', '--cwd', cwd], { env })
      let stderr = ''
      let stdout = ''
      child.stderr.on('data', (chunk) => {
        stderr += chunk
      })
      child.stdout.on('data', (chunk) => {
        stdout += chunk
        if (until !== undefined && stdout.includes(until)) {
          void untilTraced(cwd, { line: '"run.pipeline"' })
            .finally(() => child.kill())
            .catch(() => undefined)
        }
      })
      child.on('error', reject)
      child.on('close', (status) => resolve({ status, stderr }))
    })
    return { ...result, writes }
  } finally {
    server.close()
  }
}

/**
 * Runs `bernard run <key>` on a project against the GitHub stub of the demo, which holds `issues`, and returns the
 * stub's state once the run has traced its pipeline. With `env` unset the machine keeps only what is given.
 */
export async function runOnGithub(
  cwd: string,
  {
    key,
    issues,
    env,
    until = 'run',
    token = 'secret',
  }: {
    key: string
    issues: { number: number; title: string; body: string; pullRequest?: boolean }[]
    env: Record<string, string>
    until?: string
    token?: string
  },
) {
  const dir = mkdtempSync(join(tmpdir(), 'factory-github-stub-'))
  const state = join(dir, 'issues.json')
  writeFileSync(
    state,
    JSON.stringify({
      issues: issues.map((issue) => ({ id: 100000 + issue.number, pullRequest: false, ...issue })),
      subIssues: [],
      dependencies: [],
      items: [],
    }),
  )
  const probe = createServer()
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve))
  const address = probe.address()
  const port = typeof address === 'object' && address !== null ? address.port : 0
  await new Promise((resolve) => probe.close(resolve))
  // biome-ignore lint/style/noProcessEnv: the stub and the run find node and git on the machine's PATH
  const { PATH = '', HOME = '' } = process.env
  const stub = spawn(process.execPath, [stubScript], {
    env: { PATH, GH_TOKEN: token, GITHUB_STUB_PORT: String(port), GITHUB_STUB_STATE: state },
    stdio: 'ignore',
  })
  const url = `http://127.0.0.1:${port}`
  try {
    await vi.waitFor(() => fetch(`${url}/__issues`).then((response) => expect(response.ok).toBe(true)), {
      timeout: 10_000,
      interval: 50,
    })
    const result = await new Promise<{ status: number | null; stderr: string; stdout: string }>((resolve, reject) => {
      const child = spawn(process.execPath, [bin, 'run', key, '--foreground', '--cwd', cwd], {
        env: { PATH, HOME, GITHUB_API_URL: url, ...env },
      })
      let stderr = ''
      let stdout = ''
      child.stderr.on('data', (chunk) => {
        stderr += chunk
      })
      child.stdout.on('data', (chunk) => {
        stdout += chunk
        if (stdout.includes(until)) {
          void untilTraced(cwd, { line: '"run.pipeline"' })
            .then(() => untilMoved(url))
            .finally(() => child.kill())
            .catch(() => undefined)
        }
      })
      child.on('error', reject)
      child.on('close', (status) => resolve({ status, stderr, stdout }))
    })
    return { ...result, state: await (await fetch(`${url}/__issues`)).json() }
  } finally {
    stub.kill()
  }
}

async function untilMoved(url: string) {
  await vi.waitFor(
    async () => {
      const { items } = await (await fetch(`${url}/__issues`)).json()
      expect(items[0]?.moves).toHaveLength(2)
    },
    { timeout: 10_000, interval: 50 },
  )
}

const stubScript = fileURLToPath(new URL('../../../../demo/scripts/github-stub.mjs', import.meta.url))
