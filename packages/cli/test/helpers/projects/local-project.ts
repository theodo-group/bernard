import { join } from 'node:path'
import { ActorId } from '@bernard/contracts/actor-id'
import type { SupervisorKind } from '@bernard/contracts/config'
import { type BranchNaming, DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { type AttemptId, BranchName, HandoffName, StepId, type TicketId } from '@bernard/contracts/ids'
import { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import type { HarnessDriver } from '@bernard/orchestrator/ports'
import type { StepRequest } from '@bernard/orchestrator/step/step'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { id } from '@bernard/testing/ids'
import { aRunIdentity } from '@bernard/testing/run-identity'
import { aLaunch, anAttemptRef } from '@bernard/testing/step'
import { tempFolder } from '@bernard/testing/temp-folder'
import { heard } from '@bernard/testing/waits'
import { createLocalRunner } from '#cli/adapters/local/runner.ts'
import type { Runner, RunnerEvent } from '#cli/runners/runner.ts'
import type { Supervisors } from '#cli/runners/supervisor.ts'
import { createSecrets } from '#cli/secrets.ts'
import type { Choose } from '#cli/terminal/pick.ts'
import { git } from '#cli-test/helpers/machine/git.ts'
import { SUPERVISORS } from '#cli-test/helpers/machine/supervisors.ts'
import { initRepo, pushToNewRemote } from './git-project.ts'

const IDENTITY = aRunIdentity()

/** A project's checkout on `main`, with its scratch folder git-ignored, and `main` pushed to its remote. */
export function project(): string {
  const root = tempFolder('bernard-local-')
  initRepo(root, { '.gitignore': 'tmp/\n', 'README.md': 'hello\n' })
  pushToNewRemote(root, tempFolder('bernard-remote-'))
  return root
}

/** The remote of a project's checkout. */
export const remoteOf = (root: string) => git(root, 'remote', 'get-url', 'origin')

/** Another developer's checkout of the same remote, on another machine: only `main` is a local branch. */
export function otherCheckout(root: string): string {
  const other = tempFolder('bernard-other-')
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
    `pwd > ${request.ref.step}.where && printf '%s' "$BERNARD_TEST" > ${request.ref.step}.env && printf '%s' "\${BERNARD_SECRET:-}" > ${request.ref.step}.secret && (cat setup.log 2>/dev/null || true) > ${request.ref.step}.setup && echo '{"outcome":{"result":"passed","decisions":[]},"handoff":{"summary":"done"}}'`,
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
  const listeners = new Set<() => void>()
  const runs = jsonlTelemetry(tempFolder('bernard-runs-'))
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
        onEvent: (event) => {
          events.push(event)
          for (const changed of listeners) {
            changed()
          }
        },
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
  const emitted = (done: () => boolean) =>
    heard(done, {
      what: () => `${done} on the runner's events: ${JSON.stringify(events)}`,
      subscribe: (changed) => {
        listeners.add(changed)
        return () => listeners.delete(changed)
      },
    })
  const output = async (attempt: AttemptId) =>
    (await runs.read(telemetry.run, { kind: 'attempt-output', attempt })) ?? []
  const log = async (attempt: AttemptId) => (await runs.read(telemetry.run, { kind: 'attempt-log', attempt })) ?? []
  return { ready, events, emitted, telemetry, output, log }
}

/** A ticket's step, on the ticket's branch from `main`, as the orchestrator names them. */
export const step = (request: Partial<StepRequest> = {}): StepRequest => {
  const { ref = anAttemptRef({ step: id.defaultStep('implement') }) } = request
  return {
    ref,
    prompt: { params: {} },
    subagents: [],
    handoff: HandoffName.parse('implement'),
    maxSilence: 3_600_000,
    branch: BranchName.parse(`ticket/invoices-${ref.actorId.ticket}`),
    baseBranch: id.MAIN_BRANCH,
    ...request,
  }
}

export const worktree = (root: string, ticket?: TicketId) =>
  join(root, 'tmp/factory/worktrees', ticket === undefined ? 'invoices' : `invoices-${ticket}`)

/** The feature's step, on its unnamed branch until a step names it. */
export const featureStep = (request: Partial<StepRequest> = {}): StepRequest => ({
  ref: new AttemptRef(new ActorId(id.FEATURE), { step: StepId.parse('plan'), attempt: 1 }),
  prompt: { params: {} },
  subagents: [],
  handoff: HandoffName.parse('plan'),
  maxSilence: 3_600_000,
  branch: BranchName.parse('feat/invoices'),
  baseBranch: id.MAIN_BRANCH,
  ...request,
})

/** Starts the actor's working copy, as the first step of a run does, from `main`: a record needs one. */
export const began = (
  runner: Runner,
  {
    actorId,
    baseBranch = id.MAIN_BRANCH,
    naming = DEFAULT_BRANCH_NAMING,
  }: { actorId: ActorId; baseBranch?: BranchName; naming?: BranchNaming },
) =>
  runner.workingCopy?.checkpoint({
    ref: new AttemptRef(actorId, { step: id.defaultStep('implement'), attempt: 1 }),
    prompt: { params: {} },
    subagents: [],
    handoff: HandoffName.parse('implement'),
    maxSilence: 3_600_000,
    branch:
      actorId.ticket === undefined
        ? naming.featureBranch(actorId.feature)
        : naming.ticketBranch(actorId.feature, actorId.ticket),
    baseBranch,
  })
