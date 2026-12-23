import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import { afterAll, beforeAll, describe, expect, it, type TestContext } from 'vitest'
import { type CliProject, cliProject } from '#cli-test/helpers/projects/cli-project.ts'

const TICKETS_HANDOFF = { risk: 'the export of a year of invoices is slow' }
const COPY = 'docs/features/invoices/.pipeline/feature/tickets-1/handoff.json'
const WORKTREE = 'tmp/factory/worktrees/invoices-01'

type FirstStep = 'agent' | 'command'
type PullRequests = 'per-feature' | 'per-ticket'
type RecordsAdapter = 'branch' | 'mongodb'

let replSet: MongoMemoryReplSet
let databases = 0

beforeAll(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } })
}, 120_000)

afterAll(async () => {
  await replSet.stop()
})

/** Where a command step copies the tickets handoff it reads through `$BERNARD_REQUEST`. */
function readFolder({ onTestFinished }: TestContext): string {
  const folder = tempFolder('bernard-tickets-handoff-')
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }))
  return folder
}

const readRequest = `dir=$(grep -o '"ticketsHandoffDir": *"[^"]*"' "$BERNARD_REQUEST" | cut -d'"' -f4)`

const commandStep = (script: string) => `{ command: ${JSON.stringify(script)}, onPass: 'review' }`

const firstStep = (first: FirstStep, read: string) =>
  first === 'agent'
    ? `{ prompt: 'build', onPass: 'review' }`
    : commandStep(`${readRequest} && cp "$dir/handoff.json" '${read}/build-01.json'`)

function overlay({
  build,
  check,
  pullRequests = 'per-feature',
  records = 'branch',
  tickets = `{ prompt: 'tickets', onPass: 'DELIVER' }`,
}: {
  build: string
  check?: string
  pullRequests?: PullRequests
  records?: RecordsAdapter
  tickets?: string
}) {
  databases += 1
  const checkStep = check === undefined ? '' : `check: ${check}, `
  const recordsConfig = records === 'mongodb' ? `, records: { type: 'mongodb', database: 'tickets-${databases}' }` : ''
  return {
    config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' }${recordsConfig} },
  defaultPipeline: 'main',
}
`,
    pipelines: `import { z } from '@theodo/bernard/config'
export default { pipelines: {
  main: {
    upstream: { start: 'tickets', steps: { tickets: ${tickets} } },
    delivery: {
      pullRequests: '${pullRequests}',
      graphs: { ticket: { start: 'build', steps: { build: ${build}, ${checkStep}review: { gate: true, onPass: 'report' }, report: { prompt: 'report', onPass: 'DONE' } } } },
    },
  },
}, handoffs: { tickets: { risk: z.string() } } }
`,
  }
}

const env = (records: RecordsAdapter): Record<string, string> =>
  records === 'mongodb' ? { BERNARD_RECORDS_MONGODB_URI: replSet.getUri() } : {}

/** What the ticket's first step read from its `ticketsHandoffDir`. */
const firstStepRead = ({ first, project, read }: { first: FirstStep; project: CliProject; read: string }) =>
  first === 'agent'
    ? project.claude.ticketsHandoffRead('build', '01')
    : existsSync(join(read, 'build-01.json'))
      ? readFileSync(join(read, 'build-01.json'), 'utf8')
      : undefined

describe.concurrent('the tickets handoff a ticket’s first step reads', { timeout: 120_000 }, () => {
  it.for(
    (['agent', 'command'] as const).flatMap((first) =>
      (['per-feature', 'per-ticket'] as const).flatMap((pullRequests) =>
        (['branch', 'mongodb'] as const).map((records) => ({ first, pullRequests, records })),
      ),
    ),
  )(
    'reads a field the overlay declared in handoffs.tickets, from its first $first step, $pullRequests, with the records on $records',
    async ({ first, pullRequests, records }, context) => {
      const read = readFolder(context)
      const project = cliProject(
        overlay({ build: firstStep(first, read), pullRequests, records }),
        context.onTestFinished,
      )
      project.claude.handOff('tickets', TICKETS_HANDOFF)

      const { status, output } = await project.bernard(['run', 'invoices', '--foreground'], env(records))

      expect(status, output).toBe(1)
      expect(output).toContain('ticket 01  waiting on a human at review')
      expect(JSON.parse(firstStepRead({ first, project, read }) ?? 'null'), output).toEqual(TICKETS_HANDOFF)
    },
  )
})

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()

/** The run's clone of the feature's records, on the records branch. */
const recordsClone = (project: CliProject) => join(project.cwd, 'tmp/factory/records/invoices')

/** Changes the feature's records as a commit of the run's clone, pushed to the remote's records branch. */
function changeRecords(project: CliProject, change: (clone: string) => void) {
  const clone = recordsClone(project)
  change(clone)
  git(clone, 'add', '-A')
  git(clone, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', 'change the records')
  git(clone, 'push', '-q', 'origin', 'HEAD:refs/heads/bernard/records')
}

const FEATURE_LOG = 'docs/features/invoices/.pipeline/feature/log.jsonl'

/** The last line of ticket 01's log, in the run's clone of the records. */
function lastTicketLine(project: CliProject) {
  const log = readFileSync(join(recordsClone(project), 'docs/features/invoices/.pipeline/01/log.jsonl'), 'utf8')
  return JSON.parse(log.trim().split('\n').at(-1) ?? 'null')
}

/** A project whose run was stopped, with its sessions, while ticket 01's first step ran. */
async function stoppedWhileBuilding(context: TestContext) {
  const project = cliProject(overlay({ build: `{ prompt: 'build', onPass: 'review' }` }), context.onTestFinished)
  project.claude.handOff('tickets', TICKETS_HANDOFF)
  project.claude.hang('build', '01')
  const run = project.start(['run', 'invoices', '--foreground'])
  await run.until(() => project.claude.started('build', '01') === 1, {
    what: 'the session of build 01',
    timeout: 60_000,
  })
  await project.crash(run)
  project.claude.release('build', '01')
  return project
}

const copyIn = (project: CliProject) => join(project.cwd, WORKTREE, COPY)

describe.concurrent('the tickets handoff a ticket’s step is given', { timeout: 120_000 }, () => {
  it('is copied again into the ticket’s working copy by `bernard resume`', async (context) => {
    const project = await stoppedWhileBuilding(context)
    rmSync(copyIn(project))

    const { status, output } = await project.bernard(['resume', 'invoices', '--foreground'])

    expect(status, output).toBe(1)
    expect(output).toContain('ticket 01  waiting on a human at review')
    expect(JSON.parse(readFileSync(copyIn(project), 'utf8'))).toEqual(TICKETS_HANDOFF)
  })

  it('is the passed tickets attempt’s that created the ticket, not the one that failed before it', async (context) => {
    const marker = join(readFolder(context), 'failed-once')
    const tickets = [
      `if [ ! -e '${marker}' ]; then`,
      `  touch '${marker}'`,
      `  printf '%s' '{"handoff":{"risk":"from the failed attempt"}}' > "$BERNARD_HANDOFF_DIR/result.json"`,
      '  exit 1',
      'fi',
      `printf '%s' '{"handoff":{"tickets":[{"id":"01","dependsOn":[]}],"risk":"from the passed attempt"}}' > "$BERNARD_HANDOFF_DIR/result.json"`,
    ].join('\n')
    const project = cliProject(
      overlay({
        build: `{ prompt: 'build', onPass: 'review' }`,
        tickets: `{ command: ${JSON.stringify(tickets)}, onPass: 'DELIVER', onFail: 'tickets' }`,
      }),
      context.onTestFinished,
    )

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])

    expect(status, output).toBe(1)
    expect(output).toContain('ticket 01  waiting on a human at review')
    expect(JSON.parse(project.claude.ticketsHandoffRead('build', '01') ?? 'null')).toEqual({
      tickets: [{ id: '01', dependsOn: [] }],
      risk: 'from the passed attempt',
    })
    expect(
      existsSync(join(project.cwd, WORKTREE, 'docs/features/invoices/.pipeline/feature/tickets-2/handoff.json')),
    ).toBe(true)
    expect(existsSync(join(project.cwd, WORKTREE, 'docs/features/invoices/.pipeline/feature/tickets-1'))).toBe(false)
  })

  it('blocks the ticket, with no step started, when the records hold its tickets attempt but not its handoff', async (context) => {
    const project = await stoppedWhileBuilding(context)
    changeRecords(project, (clone) => rmSync(join(clone, COPY)))
    rmSync(copyIn(project))

    const { status, output } = await project.bernard(['resume', 'invoices', '--foreground'])

    const error = `ticket 01 of invoices cannot start: the handoff of its tickets attempt #1 is not in the records (looked for ${COPY})`
    expect(status, output).toBe(1)
    expect(output).toContain(`ticket 01  build waiting for a retry: ${error}`)
    expect(lastTicketLine(project)).toMatchObject({
      kind: 'result',
      step: 'build',
      outcome: { result: 'blocked', decisions: [], error },
    })
    expect(output).not.toMatch(/ticket 01: build (rejoined|#2 started)/)
    expect(project.claude.started('build', '01')).toBe(1)
    expect(existsSync(copyIn(project))).toBe(false)
  })

  it('blocks the ticket, with no step started, when the feature’s record holds no passed tickets step', async (context) => {
    const project = cliProject(
      overlay({ build: `{ prompt: 'build', onPass: 'check' }`, check: `{ prompt: 'check', onPass: 'review' }` }),
      context.onTestFinished,
    )
    project.claude.handOff('tickets', TICKETS_HANDOFF)
    project.claude.hang('build', '01')
    const run = project.start(['run', 'invoices', '--foreground'])
    await run.until(() => project.claude.started('build', '01') === 1, {
      what: 'the session of build 01',
      timeout: 60_000,
    })
    changeRecords(project, (clone) => {
      const log = join(clone, FEATURE_LOG)
      writeFileSync(log, readFileSync(log, 'utf8').replace('"result":"passed"', '"result":"failed"'))
    })
    project.claude.release('build', '01')

    const { code } = await run.closed

    const error = 'ticket 01 of invoices cannot start: the record of invoices holds no passed tickets step'
    expect(code, run.output()).toBe(1)
    expect(run.output()).toContain('ticket 01: build #1 passed')
    expect(run.output()).toContain(`ticket 01  check waiting for a retry: ${error}`)
    expect(lastTicketLine(project)).toMatchObject({
      kind: 'result',
      step: 'check',
      outcome: { result: 'blocked', decisions: [], error },
    })
    expect(run.output()).not.toContain('ticket 01: check #1 started')
    expect(project.claude.started('check', '01')).toBe(0)
  })
})

describe.concurrent('the code branch of a ticket that read its tickets handoff', { timeout: 120_000 }, () => {
  it.for(['per-feature', 'per-ticket'] as const)(
    'holds no .pipeline path once pushed, %s',
    async (pullRequests, context) => {
      const pushes = [
        `${readRequest} && test -f "$dir/handoff.json"`,
        'mkdir -p src && printf "export const exported = true\\n" > src/export.ts',
        'git add -A && git -c user.name=Test -c user.email=test@example.com commit -q -m "feat: export"',
        'git push -q origin HEAD',
      ].join(' && ')
      const project = cliProject(overlay({ build: commandStep(pushes), pullRequests }), context.onTestFinished)
      project.claude.handOff('tickets', TICKETS_HANDOFF)

      const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])

      expect(status, output).toBe(1)
      expect(output).toContain('ticket 01  waiting on a human at review')
      const origin = git(project.cwd, 'remote', 'get-url', 'origin')
      const pushed = git(origin, 'ls-tree', '-r', '--name-only', 'ticket/invoices-01').split('\n')
      expect(pushed).toContain('src/export.ts')
      expect(pushed.filter((path) => path.includes('.pipeline/'))).toEqual([])
    },
  )
})
