import { RunnerError } from '#cli/records/records.ts'
import type { Shell } from '#cli/runners/shell.ts'
import { agentFix } from '../agent.ts'
import { ssh } from '../ssh.ts'

const CALL_TIMEOUT = 60_000

export function coderRunShell({
  env,
  name,
  callTimeout = CALL_TIMEOUT,
}: {
  env: Record<string, string | undefined>
  name: string
  callTimeout?: number | undefined
}): Shell {
  return async (script, { uncapped = false, ...options } = {}) => {
    const timeout = options.timeout ?? (uncapped ? undefined : callTimeout)
    const done = await ssh(
      { env, workspace: name },
      { script: `cd ~/work || exit 1\n${script}`, ...options, ...(timeout !== undefined && { timeout }) },
    )
    if (done.timedOut) {
      throw new RunnerError(
        `workspace ${name}'s agent cannot be reached (coder ssh ${name} did not answer within ${(timeout ?? 0) / 1000} s): ${agentFix(name)}`,
      )
    }
    return done
  }
}
