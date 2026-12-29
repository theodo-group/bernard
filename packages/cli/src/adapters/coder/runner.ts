import { join } from 'node:path'
import { DEFAULT_MAX_WORKSPACES, type SupervisorKind } from '@bernard/contracts/config'
import { AttemptId } from '@bernard/contracts/ids'
import { StepNotFoundError } from '@bernard/orchestrator/ports'
import { lockOf } from '#cli/processes/lock.ts'
import { type Checkout, createGitRunner, GIT_SCRIPT_TIMEOUT } from '#cli/runners/git/git.ts'
import { lines } from '#cli/runners/lines.ts'
import type { Runner, RunnerContext } from '#cli/runners/runner.ts'
import type { Supervisor, Supervisors } from '#cli/runners/supervisor.ts'
import { takeWorkspaceSlot } from '#cli/runners/working-copy/workspace-slots.ts'
import { waitForAgent } from './agent.ts'
import { coder } from './cli.ts'
import { type HostRelease, keepHost, runsIn, spawnDetached } from './host-release.ts'
import { ensureLocalCoder } from './local-server.ts'
import { type CoderSetup, checkCoderSetup } from './setup.ts'
import { ssh } from './ssh.ts'
import { templateFolder } from './template-folder.ts'
import { adoptNamedBranch, assertBranch, branchesOf } from './workspace/branch.ts'
import { coderWorkspaceSlots, holdsWorkspaceSlot } from './workspace/slots.ts'
import { workspaceSupervisor } from './workspace/supervisor.ts'
import { ensureWorkspace, withRetries, workspaces } from './workspace.ts'
import { workspaceName } from './workspace-name.ts'

export interface CoderSettings {
  template: string
  repo: string
  dockerfile?: string | undefined
  local?: boolean | undefined
  supervisor: SupervisorKind
  maxWorkspaces?: number | undefined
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
  const stopped = new AbortController()
  const slots = coderWorkspaceSlots(
    { env, template: settings.template },
    { limit: settings.maxWorkspaces ?? DEFAULT_MAX_WORKSPACES, pollMs: context.pollMs },
  )
  const workspaceSupervisors = new Map<string, Promise<Supervisor>>()
  const supervisorIn = (name: string) =>
    workspaceSupervisor(name, {
      wanted: supervisors[settings.supervisor],
      none: supervisors.none,
      shell: (script, options) =>
        ssh({ env, workspace: name }, { script: `cd ~/work || exit 2\n${script}`, ...options }),
      emit,
    })
  const slotUnlessRunning = async (
    owner: Checkout,
    { name, existing }: { name: string; existing: { status: string } | undefined },
  ) => {
    if (existing === undefined || !holdsWorkspaceSlot(existing)) {
      await takeWorkspaceSlot(slots, { owner, name, emit, signal: stopped.signal })
    }
  }
  const deleteWorkspace = async (where: string) => {
    slots.release(where)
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
    slots.release(where)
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
    // branch the slug named on the remote, if any (IDR branches-and-pull-requests).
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
        const existing = (await workspaces(env)).get(name)
        if (purpose === 'rejoin' && existing === undefined) {
          throw new StepNotFoundError(`${name} has no workspace to rejoin a step in`)
        }
        await slotUnlessRunning(checkout, { name, existing })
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
        ).catch((error: unknown) => {
          slots.release(name)
          throw error
        })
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
        slots.release(where)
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
      releaseFeature: async (feature, { archived, pushed }) => {
        ended = true
        const where = workspaceName(feature, undefined)
        if (!runsIn(where, env)) {
          return deleteWorkspace(where)
        }
        keepHost(
          { workspace: where, archived, end: { mode: 'delete', pushed } },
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
              latest: join(root, context.scratch, `park-${where}.pid`),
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
    stopAttached: () => {
      stopped.abort()
      return runner.stopAttached()
    },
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
