import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { stopLeftAttempts } from '#cli/runners/supervised-attempt.ts'
import { SUPERVISORS } from './supervisors.ts'

export const tmuxDir = dirname(execFileSync('bash', ['-c', 'command -v tmux'], { encoding: 'utf8' }).trim())

export function stopLeftAttemptsIn(parent: string, below = ''): void {
  if (!existsSync(parent)) {
    return
  }
  for (const name of readdirSync(parent)) {
    const folder = join(parent, name, below)
    if (existsSync(folder)) {
      execFileSync('bash', ['-c', stopLeftAttempts(Object.values(SUPERVISORS), 'tmp/factory')], {
        cwd: folder,
        env: { PATH: `${tmuxDir}:/usr/bin:/bin` },
      })
    }
  }
}
