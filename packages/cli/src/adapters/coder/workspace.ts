import type { BranchName } from '@bernard/contracts/ids'
import { exec } from '#cli/processes/process.ts'
import { NoBranchError } from '#cli/runners/git/git.ts'
import type { RunnerEvent } from '#cli/runners/runner.ts'
import { agentShutDown } from './agent.ts'
import { coder, failure, WorkspaceTimeoutError } from './cli.ts'
import { listed } from './list.ts'

/** A checkout that cannot list the remote's branches: the run stops instead of making a workspace for a guess. */
class RemoteUnreachableError extends Error {}

export interface WorkspaceBranches {
  branch: BranchName
  /** Undefined for a read of a record, which names none: the workspace is made from a branch the remote has, else a `NoBranchError`. */
  base: BranchName | undefined
  withDb: boolean
}

interface WorkspaceWork {
  template: string
  repo: string
  emit: (event: RunnerEvent) => void
  root: string
  env: Record<string, string | undefined>
  log: (chunk?: string) => void
  onFatal: (error: Error) => void
}

/**
 * A ticket's workspace is on the ticket's branch, with a database for its tests. A feature's workspace is on
 * the feature's branch, without one. A branch the remote does not have starts from `base`, when the request names one. A running workspace
 * whose agent shut down is restarted. Whether it was created.
 */
export async function ensureWorkspace(
  { name, branches: { branch, base, withDb }, update }: { name: string; branches: WorkspaceBranches; update: boolean },
  work: WorkspaceWork,
): Promise<'created' | 'updated' | undefined> {
  const { emit, root, env } = work
  let done: 'created' | 'updated' | undefined
  await withRetries({ name, emit }, async () => {
    const existing = (await workspaces(env)).get(name)
    if (existing === undefined) {
      // A read of a record names no base: a branch the remote lacks has no record, and no workspace is made for it.
      const from = base ?? (await existingBranch({ root, env }, { branch, named: !withDb }))
      if (from === undefined) {
        throw new NoBranchError(`${branch} is not on the remote, and no base branch was given to make it from`)
      }
      done = 'created'
      emit({ type: 'environment', where: name, action: 'create' })
      await createWorkspace(
        { name, parameters: { repo: work.repo, branch, base: from, with_db: String(withDb) } },
        work,
      )
    } else if (update && existing.outdated) {
      done = 'updated'
      emit({ type: 'environment', where: name, action: 'update' })
      await coder(['update', name], { env })
    } else if (existing.status !== 'running') {
      // A stopped workspace, or one whose last build failed: building it again starts it.
      emit({ type: 'environment', where: name, action: 'start' })
      await coder(['start', name, '--yes'], { env })
    } else if (await agentShutDown(name, env)) {
      emit({ type: 'environment', where: name, action: 'restart' })
      await coder(['restart', name, '--yes'], { env })
    }
  })
  return done
}

async function createWorkspace(
  { name, parameters }: { name: string; parameters: Record<string, string> },
  { template, env, log, onFatal }: WorkspaceWork,
): Promise<void> {
  const flags = Object.entries(parameters).flatMap(([key, value]) => ['--parameter', `${key}=${value}`])
  const created = await exec('coder', {
    args: ['create', name, '--template', template, ...flags, '--yes'],
    timeout: CREATE_TIMEOUT,
    onOutput: log,
    env,
  })
  log()
  if (created.timedOut) {
    const error = new WorkspaceTimeoutError(
      `workspace ${name} was not created within ${CREATE_TIMEOUT / 60_000} minutes: its build output is in the attempt ${name}/create`,
    )
    onFatal(error)
    throw error
  }
  if (created.code !== 0) {
    throw new Error(`coder create failed: ${failure(created.stderr)}`)
  }
}

/**
 * The branch of the project's remote a workspace is made from when its request names no base: `branch` itself, or for a
 * feature, whose branch a step may have named, the first `<branch>-<slug>`. Undefined when the remote has none. A
 * checkout that cannot ask, with no remote or one that cannot be reached, throws: no workspace is made then.
 */
async function existingBranch(
  { root, env }: { root: string; env: Record<string, string | undefined> },
  { branch, named }: { branch: BranchName; named: boolean },
): Promise<string | undefined> {
  const patterns = named ? [branch, `${branch}-*`] : [branch]
  const asked = await exec('git', { args: ['ls-remote', '--heads', 'origin', ...patterns], cwd: root, env })
  if (asked.code !== 0) {
    throw new RemoteUnreachableError(`the remote's branches cannot be listed: ${asked.stderr.trim()}`)
  }
  const [found] = asked.stdout
    .split('\n')
    .flatMap((line) => line.split('\trefs/heads/')[1] ?? [])
    .sort()
  return found
}

const CREATE_TIMEOUT = 10 * 60_000

/** The workspaces of the Coder deployment, by name, with the status of their latest build. */
export async function workspaces(
  env: Record<string, string | undefined>,
): Promise<Map<string, { status: string; outdated: boolean }>> {
  const all = await listed(env)
  return new Map([...all].map(([name, { status, outdated }]) => [name, { status, outdated }]))
}

function isFinal(error: unknown): boolean {
  return (
    error instanceof WorkspaceTimeoutError || error instanceof NoBranchError || error instanceof RemoteUnreachableError
  )
}

function retriedAction(message: string): 'stop' | 'start' | 'restart' | 'update' | 'create' {
  if (message.startsWith('coder delete ')) {
    return 'stop'
  }
  return (
    (['stop', 'start', 'restart', 'update'] as const).find((verb) => message.startsWith(`coder ${verb} `)) ?? 'create'
  )
}

/** Workspace builds can fail for reasons of the moment, such as a provider that does not start: try again. */
export async function withRetries(
  { name, emit, attempts = 3 }: { name: string; emit: (event: RunnerEvent) => void; attempts?: number },
  work: () => Promise<void>,
): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await work()
    } catch (error) {
      if (isFinal(error)) {
        throw error
      }
      const message = error instanceof Error ? error.message : String(error)
      const action = retriedAction(message)
      emit({ type: 'environment', where: name, action, error: message.split('\n').slice(-3).join(' ') })
      if (attempt >= attempts) {
        throw error
      }
      await new Promise((resolve) => setTimeout(resolve, 5000 * attempt))
    }
  }
}
