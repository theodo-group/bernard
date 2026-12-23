import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { exec } from '#cli/processes/process.ts'
import type { RunHost } from '#cli/runners/run-host.ts'
import { type ShellHost, tmuxRunHost } from '#cli/runners/tmux-run-host.ts'
import { testEnv, tmuxDir } from '#cli-test/helpers/machine/test-env.ts'

export function runServerOf(root: string): string {
  return execFileSync('bash', ['-c', `echo "bernard-run-$(pwd -P | cksum | cut -d' ' -f1)"`], {
    cwd: root,
    encoding: 'utf8',
  }).trim()
}

export function killRunServer(root: string): void {
  try {
    execFileSync(join(tmuxDir, 'tmux'), ['-L', runServerOf(root), 'kill-server'], { stdio: 'ignore' })
  } catch {}
}

export function checkoutHost(
  root: string,
  { bernard, env, bin = [] }: { bernard: string[]; env: Record<string, string | undefined>; bin?: string[] },
): RunHost {
  return tmuxRunHost(checkoutShellHost(root, { bernard, env, bin }))
}

export function checkoutShellHost(
  root: string,
  { bernard, env, bin = [] }: { bernard: string[]; env: Record<string, string | undefined>; bin?: string[] },
): ShellHost {
  const path = { ...env, PATH: `${tmuxDir}:${env.PATH ?? testEnv().PATH}` }
  return {
    where: `the checkout ${root}`,
    shell: (script, options) => exec('bash', { args: ['-s'], ...options, stdin: script, cwd: root, env: path }),
    bernard,
    bin,
  }
}
