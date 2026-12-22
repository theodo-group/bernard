import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type BranchNaming, DEFAULT_BRANCH_NAMING } from '@bernard/contracts/branch-naming'
import type { SupervisorKind } from '@bernard/contracts/config'
import { type AttemptId, BranchName, HandoffName, StepId, type TicketId } from '@bernard/contracts/ids'
import type { HarnessDriver } from '@bernard/orchestrator/ports'
import type { RecordOwner } from '@bernard/orchestrator/record/layout'
import type { StepRequest } from '@bernard/orchestrator/step/step'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { id } from '@bernard/testing/ids'
import { aRunIdentity } from '@bernard/testing/run-identity'
import { aLaunch } from '@bernard/testing/step'
import { createLocalRunner } from '#cli/adapters/local/runner.ts'
import type { Choose } from '#cli/pick.ts'
import type { Runner, RunnerEvent } from '#cli/runners/runner.ts'
import type { Supervisors } from '#cli/runners/supervisor.ts'
import { createSecrets } from '#cli/secrets.ts'
import { SUPERVISORS } from './supervisors.ts'

const IDENTITY = aRunIdentity()

export const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()

// WARNING: on macOS the temporary folder is behind a symlink (/var is /private/var), and a shell's $PWD and pwd resolve it: a path a test builds from a folder must already be resolved to equal one a command reports.
const temporaryDirectory = (prefix: string) => realpathSync(mkdtempSync(join(tmpdir(), prefix)))

/** A project's checkout on `main`, with its scratch folder git-ignored, and `main` pushed to its remote. */
export function project(): string {
  const { root, remote } = seeded()
  git(root, 'remote', 'set-url', 'origin', remote)
  return root
}

function seeded(): { root: string; remote: string } {
  const root = temporaryDirectory('bernard-local-')
  git(root, 'init', '-q', '-b', 'main')
  git(root, 'config', 'user.name', 'Bernard')
  git(root, 'config', 'user.email', 'bernard@example.com')
  writeFileSync(join(root, '.gitignore'), 'tmp/\n')
  writeFileSync(join(root, 'README.md'), 'hello\n')
  git(root, 'add', '-A')
  git(root, 'commit', '-q', '-m', 'init')
  const remote = temporaryDirectory('bernard-remote-')
  git(remote, 'init', '-q', '--bare', '-b', 'main')
  git(root, 'remote', 'add', 'origin', remote)
  git(root, 'push', '-q', '-u', 'origin', 'main')
  return { root, remote }
}

/** The remote of a project's checkout. */
export const remoteOf = (root: string) => git(root, 'remote', 'get-url', 'origin')

/** Another developer's checkout of the same remote, on another machine: only `main` is a local branch. */
export function otherCheckout(root: string): string {
  const other = temporaryDirectory('bernard-other-')
  git(other, 'clone', '-q', remoteOf(root), '.')
  git(other, 'config', 'user.name', 'Bernard')
  git(other, 'config', 'user.email', 'bernard@example.com')
  return other
}

/**
 * A session that writes where it ran, the variable it was given, the factory's secret it inherited, and the setup log it found, then answers `passed`.
 */
export const driver: HarnessDriver = {
  model: () => undefined,
  effort: () => undefined,
  command: (request) => [
    'sh',
    '-c',
    `pwd > ${request.step}.where && printf '%s' "$BERNARD_TEST" > ${request.step}.env && printf '%s' "\${BERNARD_SECRET:-}" > ${request.step}.secret && (cat setup.log 2>/dev/null || true) > ${request.step}.setup && echo '{"outcome":{"result":"passed","openQuestions":[]},"handoff":{"summary":"done"}}'`,
  ],
  environment: () => ({ BERNARD_TEST: 'from the driver' }),
  answer: (_request, output) => JSON.parse(output.trim().split('\n').at(-1) ?? ''),
  readable: (line) => ({ text: line }),
}

// biome-ignore lint/style/noProcessEnv: the sessions find git and the shell on the machine's PATH
export const machine = process.env

export function localRunner(
  root: string,
  {
    worktree = {},
    session = driver,
    env = machine,
    supervisor = 'none',
    supervisors = SUPERVISORS,
    choose,
    naming = DEFAULT_BRANCH_NAMING,
  }: {
    worktree?: { copy?: string[]; setup?: string }
    session?: HarnessDriver
    env?: Record<string, string | undefined>
    supervisor?: SupervisorKind
    supervisors?: Supervisors
    choose?: Choose
    naming?: BranchNaming
  } = {},
) {
  const events: RunnerEvent[] = []
  const runs = jsonlTelemetry(temporaryDirectory('bernard-runs-'))
  const telemetry = runs.start(IDENTITY)
  const runner = createLocalRunner(
    { worktree: { copy: [], ...worktree }, supervisor },
    {
      context: {
        naming,
        driver: session,
        launchOf: () => aLaunch(),
        telemetry,
        features: 'docs/features',
        root,
        scratch: 'tmp/factory',
        env,
        secrets: createSecrets([]),
        pollMs: 50,
        onEvent: (event) => events.push(event),
        onFatal: (error) => {
          throw error
        },
      },
      setup: { choose, say: () => {} },
      supervisors: supervisors,
    },
  )
  // The run prepares the runner before its first step.
  const ready = runner.prepare({ checked: false }).then(() => runner)
  const output = async (attempt: AttemptId) =>
    (await runs.read(telemetry.run, { kind: 'attempt-output', attempt })) ?? []
  const log = async (attempt: AttemptId) => (await runs.read(telemetry.run, { kind: 'attempt-log', attempt })) ?? []
  return { ready, events, telemetry, output, log }
}

/** A ticket's step, on the ticket's branch from `main`, as the orchestrator names them. */
export const step = (request: Partial<StepRequest> = {}): StepRequest => {
  const ticket = request.ticket ?? id.FIRST_TICKET
  return {
    feature: id.FEATURE,
    ticket,
    step: id.defaultStep('implement'),
    prompt: { params: {} },
    subagents: [],
    handoff: HandoffName.parse('implement'),
    maxSilence: 60_000,
    attempt: 1,
    branch: BranchName.parse(`ticket/invoices-${ticket}`),
    baseBranch: id.MAIN_BRANCH,
    ...request,
  }
}

export const worktree = (root: string, ticket?: TicketId) =>
  join(root, 'tmp/factory/worktrees', ticket === undefined ? 'invoices' : `invoices-${ticket}`)

/** The feature's step, on its unnamed branch until a step names it. */
export const featureStep = (request: Partial<StepRequest> = {}): StepRequest => ({
  feature: id.FEATURE,
  step: StepId.parse('plan'),
  prompt: { params: {} },
  subagents: [],
  handoff: HandoffName.parse('plan'),
  maxSilence: 60_000,
  attempt: 1,
  branch: BranchName.parse('feat/invoices'),
  baseBranch: id.MAIN_BRANCH,
  ...request,
})

/** Starts the owner's working copy, as the first step of a run does, from `main`: a record needs one. */
export const began = (
  runner: Runner,
  {
    baseBranch = id.MAIN_BRANCH,
    naming = DEFAULT_BRANCH_NAMING,
    ...owner
  }: RecordOwner & { baseBranch?: BranchName; naming?: BranchNaming },
) =>
  runner.workingCopy?.checkpoint({
    feature: owner.feature,
    ...(owner.ticket !== undefined && { ticket: owner.ticket }),
    step: id.defaultStep('implement'),
    prompt: { params: {} },
    subagents: [],
    handoff: HandoffName.parse('implement'),
    maxSilence: 60_000,
    attempt: 1,
    branch:
      owner.ticket === undefined
        ? naming.featureBranch(owner.feature)
        : naming.ticketBranch(owner.feature, owner.ticket),
    baseBranch,
  })
