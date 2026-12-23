import { join } from 'node:path'
import type { BranchNaming } from '@bernard/contracts/branch-naming'
import type { SupervisorKind } from '@bernard/contracts/config'
import { AttemptId, type FeatureName, type TicketId } from '@bernard/contracts/ids'
import { StepNotFoundError } from '@bernard/orchestrator/ports'
import { lockOf } from '#cli/lock.ts'
import { type Exec, exec } from '#cli/process.ts'
import { type Checkout, createGitRunner, GIT_SCRIPT_TIMEOUT } from '#cli/runners/git/git.ts'
import { lines } from '#cli/runners/lines.ts'
import type { Runner, RunnerContext } from '#cli/runners/runner.ts'
import { quote, type ShellOptions } from '#cli/runners/shell.ts'
import type { Supervisor, Supervisors } from '#cli/runners/supervisor.ts'
import { waitForAgent } from './agent.ts'
import { coder } from './cli.ts'
import { type HostRelease, keepHost, runsIn, spawnDetached } from './host-release.ts'
import { ensureLocalCoder } from './local-server.ts'
import { type CoderSetup, checkCoderSetup } from './setup.ts'
import { templateFolder } from './template-folder.ts'
import { ensureWorkspace, type WorkspaceBranches, withRetries, workspaces } from './workspace.ts'
import { workspaceSupervisor } from './workspace-supervisor.ts'

export interface CoderSettings {
  template: string
  repo: string
  dockerfile?: string | undefined
  local?: boolean | undefined
  supervisor: SupervisorKind
}

/**
 * The runner port on Coder: one workspace per ticket in flight, created on its first step and reused by
 * the next ones, plus one per feature for its upstream steps. Each step is a fresh harness session.
 */
export function createCoderRunner(
  settings: CoderSettings,
  {
    context,
    setup,
    supervisors,
    host = { pid: process.pid, spawn: spawnDetached },
  }: {
    context: RunnerContext
    setup: CoderSetup
    supervisors: Supervisors
    host?: HostRelease
  },
): Runner {
  const { telemetry, onEvent: emit, onFatal, root } = context
  // Warning: on a local server, a direct connection from macOS into the Docker containers stalls coder ssh for
  // tens of seconds before it connects; the server's relay, on the same machine, does not.
  const env = settings.local ? { ...context.env, CODER_DISABLE_DIRECT_CONNECTIONS: 'true' } : context.env
  const checked = new Set<string>()
  const ready = new Set<string>()
  const current = new Set<string>()
  const held = new Set<string>()
  let ended = false
  const workspaceSupervisors = new Map<string, Promise<Supervisor>>()
  const supervisorIn = (name: string) =>
    workspaceSupervisor(name, {
      wanted: supervisors[settings.supervisor],
      none: supervisors.none,
      shell: (script, options) =>
        ssh({ env, workspace: name }, { script: `cd ~/work || exit 2\n${script}`, ...options }),
      emit,
    })
  const deleteWorkspace = async (where: string) => {
    checked.delete(where)
    ready.delete(where)
    held.delete(where)
    workspaceSupervisors.delete(where)
    // A resumed run releases again the tickets that were done before: their workspace is gone.
    if (!(await workspaces(env)).has(where)) {
      return
    }
    emit({ type: 'environment', where, action: 'stop' })
    await withRetries({ name: where, emit }, async () => {
      await coder(['delete', where, '--yes'], { env })
    })
  }
  const detachedStepRuns = async (where: string) => {
    const { code } = await ssh(
      { env, workspace: where },
      {
        script: `cd ~/work || exit 2\n${supervisors[settings.supervisor].detachedRunning}`,
        timeout: GIT_SCRIPT_TIMEOUT,
      },
    )
    return code === 0
  }
  const stopWorkspace = async (where: string, { keepDetached = false }: { keepDetached?: boolean } = {}) => {
    checked.delete(where)
    ready.delete(where)
    if ((await workspaces(env)).get(where)?.status !== 'running') {
      return
    }
    if (keepDetached && (await detachedStepRuns(where))) {
      emit({
        type: 'warning',
        message: `workspace ${where} is kept running: a step still runs in it, which a resumed run follows`,
      })
      return
    }
    emit({ type: 'environment', where, action: 'stop' })
    await withRetries({ name: where, emit }, async () => {
      await coder(['stop', where, '--yes'], { env })
    })
  }
  const settle = async ({ name, created }: { name: string; created: boolean }, checkout: Checkout) => {
    if (!checked.has(name)) {
      await waitForAgent(name, { emit, onFatal, env })
    }
    // A feature's workspace created again, as a resumed run does, is on its unnamed branch: it takes the
    // branch the slug named on the remote, if any (ADR-0029).
    if (created && checkout.ticket === undefined && checkout.branch === undefined) {
      await adoptNamedBranch({ env, name, naming: context.naming }, checkout.feature)
    }
    if (!checked.has(name)) {
      await assertBranch({ env, name, naming: context.naming }, checkout)
      checked.add(name)
    }
  }
  const runner = createGitRunner(
    {
      name: ({ feature, ticket }) => workspaceName(feature, ticket),
      async prepare(checkout, { name, purpose }) {
        // Warning: only a step updates an outdated workspace: a record's read or a rejoined step may find a step
        // of a stopped run still working there under tmux, which the update would kill.
        const update = settings.local === true && purpose === 'step' && !current.has(name)
        if (ready.has(name) && !update) {
          return
        }
        if (purpose === 'rejoin' && !(await workspaces(env)).has(name)) {
          throw new StepNotFoundError(`${name} has no workspace to rejoin a step in`)
        }
        const done = await ensureWorkspace(
          { name, branches: branchesOf(context.naming, checkout), update },
          {
            template: settings.template,
            repo: settings.repo,
            emit,
            root,
            env,
            log: lines((line) =>
              telemetry.append({ kind: 'attempt-log', attempt: AttemptId.parse(`${name}/create`) }, line),
            ),
            onFatal,
          },
        )
        held.add(name)
        if (update) {
          current.add(name)
        }
        if (done === 'updated') {
          checked.delete(name)
          workspaceSupervisors.delete(name)
        }
        await settle({ name, created: done === 'created' }, checkout)
        ready.add(name)
      },
      shell: ({ feature, ticket }, { script, ...options }) =>
        ssh(
          { env, workspace: workspaceName(feature, ticket) },
          { script: `cd ~/work || exit 1\n${script}`, ...options },
        ),
      supervisor: (name) => {
        let known = workspaceSupervisors.get(name)
        if (known === undefined) {
          known = supervisorIn(name)
          workspaceSupervisors.set(name, known)
          known.catch(() => workspaceSupervisors.delete(name))
        }
        return known
      },
      supervisors,
      ticketBranches: 'remote',
      runner: 'coder',
      async discard(feature, ticket) {
        const where = workspaceName(feature, ticket)
        checked.delete(where)
        ready.delete(where)
        held.delete(where)
        workspaceSupervisors.delete(where)
        if (!(await workspaces(env)).has(where)) {
          return
        }
        emit({ type: 'environment', where, action: 'stop' })
        await coder(['delete', where, '--yes'], { env })
      },
      park: (feature, ticket) => stopWorkspace(workspaceName(feature, ticket)),
      // The workspace goes with its containers, volume and network: its branch is on the remote.
      release: ({ feature, ticket }) => deleteWorkspace(workspaceName(feature, ticket)),
      releaseFeature: async (feature, { archived }) => {
        ended = true
        const where = workspaceName(feature, undefined)
        if (!runsIn(where, env)) {
          return deleteWorkspace(where)
        }
        keepHost(
          { workspace: where, archived, end: { mode: 'delete' } },
          { emit, say: setup.say, host, log: join(root, context.scratch, `release-${where}.log`), env },
        )
      },
      parkFeature: async (feature, { archived }) => {
        if (ended) {
          return
        }
        ended = true
        const where = workspaceName(feature, undefined)
        const ticketsStopped = Promise.all(
          [...held].filter((name) => name !== where).map((name) => stopWorkspace(name, { keepDetached: true })),
        )
        if (!runsIn(where, env)) {
          await Promise.all([ticketsStopped, stopWorkspace(where, { keepDetached: true })])
          return
        }
        keepHost(
          {
            workspace: where,
            archived,
            end: {
              mode: 'stop',
              lock: lockOf({ root, scratch: context.scratch }, feature),
              dir: root,
              detachedRunning: supervisors[settings.supervisor].detachedRunning,
            },
          },
          { emit, say: setup.say, host, log: join(root, context.scratch, `park-${where}.log`), env },
        )
        await ticketsStopped
      },
    },
    context,
  )
  return {
    ...runner,
    prepare: async ({ checked }) => {
      if (!checked) {
        await checkCoderRunner(settings, { checkout: { root, scratch: context.scratch }, setup })
      }
    },
  }
}

export async function checkCoderRunner(
  settings: CoderSettings,
  { checkout, setup }: { checkout: { root: string; scratch: string }; setup: CoderSetup },
): Promise<void> {
  const folder = templateFolder(checkout, settings.dockerfile)
  if (settings.local) {
    await ensureLocalCoder({ say: setup.say, env: setup.env })
  }
  await checkCoderSetup({ name: settings.template, folder, local: settings.local === true }, setup)
}

/**
 * The branch a workspace is on, and the one it starts from when the remote has none. A request names them. A
 * record's owner does not: a ticket's workspace is on the ticket's branch, and a feature's on its unnamed one.
 */
export function branchesOf(naming: BranchNaming, checkout: Checkout): WorkspaceBranches {
  const { feature, ticket, branch, baseBranch } = checkout
  if (ticket !== undefined) {
    return { branch: branch ?? naming.ticketBranch(feature, ticket), base: baseBranch, withDb: true }
  }
  return { branch: branch ?? naming.featureBranch(feature), base: baseBranch, withDb: false }
}

/**
 * A reused workspace keeps the branch it was built on, which can be another one than the run expects, such as
 * a feature's workspace built on the base branch before ADR-0029: the run stops instead of writing there.
 */
async function assertBranch(
  { env, name, naming }: { env: Record<string, string | undefined>; name: string; naming: BranchNaming },
  checkout: Checkout,
): Promise<void> {
  const { code, stdout, stderr, timedOut } = await ssh(
    { env, workspace: name },
    { script: 'set -euo pipefail\ncd ~/work\ngit branch --show-current', timeout: GIT_SCRIPT_TIMEOUT },
  )
  if (code !== 0) {
    throw new Error(`the branch of ${name} cannot be read: ${timedOut ? 'timed out' : stderr.trim()}`)
  }
  const current = stdout.trim()
  const { branch } = branchesOf(naming, checkout)
  const unnamedFeature = checkout.ticket === undefined && checkout.branch === undefined
  const expected = unnamedFeature ? `${branch} or ${naming.featureBranchPrefix(checkout.feature)}<slug>` : branch
  const matches = unnamedFeature
    ? current === branch || naming.branchSlug(checkout.feature, current) !== undefined
    : current === branch
  if (!matches) {
    throw new Error(
      `workspace ${name} is on ${current || 'no branch'}, expected ${expected}: delete it with coder delete ${name} --yes`,
    )
  }
}

async function adoptNamedBranch(
  { env, name, naming }: { env: Record<string, string | undefined>; name: string; naming: BranchNaming },
  feature: FeatureName,
): Promise<void> {
  const { code, stderr, timedOut } = await ssh(
    { env, workspace: name },
    { script: `set -euo pipefail\ncd ~/work\n${adoptFeatureBranch(naming, feature)}`, timeout: GIT_SCRIPT_TIMEOUT },
  )
  if (code !== 0) {
    throw new Error(`the feature's branch in ${name} cannot be checked out: ${timedOut ? 'timed out' : stderr.trim()}`)
  }
}

/** Checks out the feature's named branch from the remote, when the working copy is on its unnamed one. */
export function adoptFeatureBranch(naming: BranchNaming, feature: FeatureName): string {
  const unnamed = quote(naming.featureBranch(feature))
  return [
    `[ "$(git branch --show-current)" = ${unnamed} ] || exit 0`,
    `named=$(git ls-remote --heads origin ${quote(naming.featureBranchGlob(feature))} | sed 's#.*refs/heads/##')`,
    '[ -n "$named" ] || exit 0',
    '[ "$(printf \'%s\\n\' "$named" | wc -l)" -eq 1 ] || { echo "several branches for the feature: $named" >&2; exit 1; }',
    'git fetch -q origin "+refs/heads/$named:refs/remotes/origin/$named"',
    'git checkout -q -B "$named" --track "origin/$named"',
  ].join('\n')
}

/** Coder names: letters, digits and single hyphens, at most 32 characters. */
export function workspaceName(feature: FeatureName, ticket?: TicketId): string {
  const slug = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
  const suffix = slug(ticket ?? 'plan')
  return `${slug(feature)
    .slice(0, 31 - suffix.length)
    .replace(/-$/, '')}-${suffix}`
}

/** Runs a bash script in the workspace, once its startup scripts are done. */
export function ssh(
  { env, workspace }: { env: Record<string, string | undefined>; workspace: string },
  { script, ...options }: ShellOptions & { script: string },
): Promise<Exec> {
  // Warning: with no usable token, git falls back to Coder's askpass, which waits for a browser login nobody gives:
  // without prompts, a missing credential fails the script at once instead of at its timeout.
  const stdin = `export GIT_TERMINAL_PROMPT=0\nunset GIT_ASKPASS SSH_ASKPASS\n${script}`
  return exec('coder', { args: ['ssh', workspace, '--wait=yes', '--', 'bash', '-s'], ...options, stdin, env })
}
