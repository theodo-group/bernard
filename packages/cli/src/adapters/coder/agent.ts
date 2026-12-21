import type { RunnerEvent } from '#cli/runners/runner.ts'
import { sleep } from '#cli/time.ts'
import { WorkspaceTimeoutError } from './cli.ts'
import { listed } from './list.ts'

/**
 * Waits for the workspace's agent to connect and finish its startup script, which `coder ssh --wait=yes`
 * would wait on silently and forever. Reports the wait every `every` milliseconds, and stops the run after
 * `timeout`, or as soon as the agent missed the Coder's connection timeout or the startup script failed.
 */
export async function waitForAgent(
  name: string,
  {
    emit,
    onFatal,
    env,
    timeout = AGENT_TIMEOUT,
    every = AGENT_REPORT_EVERY,
    poll = 2000,
  }: {
    emit: (event: RunnerEvent) => void
    onFatal: (error: Error) => void
    env: Record<string, string | undefined>
    timeout?: number
    every?: number
    poll?: number
  },
): Promise<void> {
  const started = Date.now()
  let reported = started
  for (;;) {
    const agent = (await agents(env)).get(name)
    if (agent?.status === 'connected' && agent.lifecycle === 'ready') {
      return
    }
    const failure = agentFailure(name, agent)
    if (failure !== undefined) {
      onFatal(failure)
      throw failure
    }
    const now = Date.now()
    if (now - started >= timeout) {
      const error = new WorkspaceTimeoutError(
        `${name}'s agent is not ready within ${timeout / 60_000} min (${agent?.status ?? 'no agent'}, ${agent?.lifecycle ?? 'unknown'}): ${agentFix(name)}`,
      )
      onFatal(error)
      throw error
    }
    if (now - reported >= every) {
      reported = now
      emit({ type: 'environment', where: name, action: 'wait', waited: (now - started) / 60_000 })
    }
    await sleep(poll)
  }
}

export function agentFix(name: string): string {
  return `coder restart ${name} --yes, or coder delete ${name} --yes`
}

function agentFailure(name: string, agent: { status: string; lifecycle: string } | undefined): Error | undefined {
  const fix = agentFix(name)
  if (agent?.status === 'timeout') {
    return new WorkspaceTimeoutError(
      `${name}'s agent did not connect within the Coder's connection timeout, the workspace may not reach the Coder: ${fix}`,
    )
  }
  if (agent !== undefined && SHUT_DOWN.includes(agent.lifecycle)) {
    return new WorkspaceTimeoutError(`${name}'s agent shut down (${agent.lifecycle}): ${fix}`)
  }
  if (agent?.lifecycle === 'start_error' || agent?.lifecycle === 'start_timeout') {
    return new WorkspaceTimeoutError(`${name}'s startup script failed (${agent.lifecycle}): ${fix}`)
  }
  return undefined
}

/**
 * Whether the workspace's agent shut down while its build still says running, as when its container is gone:
 * the agent never comes back until the workspace is built again.
 */
export async function agentShutDown(name: string, env: Record<string, string | undefined>): Promise<boolean> {
  const agent = (await agents(env)).get(name)
  return agent !== undefined && SHUT_DOWN.includes(agent.lifecycle)
}

export const SHUT_DOWN = ['shutting_down', 'shutdown_timeout', 'shutdown_error', 'off']
const AGENT_TIMEOUT = 5 * 60_000
const AGENT_REPORT_EVERY = 30_000

/** The agent of each workspace of the Coder deployment, by workspace name: whether it is connected and started. */
async function agents(
  env: Record<string, string | undefined>,
): Promise<Map<string, { status: string; lifecycle: string }>> {
  const all = await listed(env)
  return new Map([...all].flatMap(([name, { agent }]) => (agent === undefined ? [] : [[name, agent] as const])))
}
