import { GIT_SCRIPT_TIMEOUT } from '#cli/runners/git/git.ts'
import type { RunnerContext } from '#cli/runners/runner.ts'
import type { Shell } from '#cli/runners/shell.ts'
import { type Supervisor, supervisorPresent } from '#cli/runners/supervisor.ts'

export async function workspaceSupervisor(
  name: string,
  { wanted, none, shell, emit }: { wanted: Supervisor; none: Supervisor; shell: Shell; emit: RunnerContext['onEvent'] },
): Promise<Supervisor> {
  if (wanted.package === undefined) {
    return wanted
  }
  const present = await supervisorPresent(shell, { supervisor: wanted, where: name, timeout: GIT_SCRIPT_TIMEOUT })
  if (!present) {
    emit({
      type: 'warning',
      message: `workspace ${name} has no ${wanted.package}: its steps run attached, and a dropped connection or a stopped run runs them again: add it to the image of the template's workspaces`,
    })
    return none
  }
  return wanted
}
