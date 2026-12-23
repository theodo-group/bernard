import { type Exec, exec } from '#cli/processes/process.ts'
import type { ShellOptions } from '#cli/runners/shell.ts'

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
