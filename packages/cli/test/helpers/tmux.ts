import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { stopLeftAttempts } from '#cli/runners/supervised-attempt.ts'
import { SUPERVISORS } from './supervisors.ts'
import { testEnv } from './test-env.ts'

export function stopLeftAttemptsIn(parent: string, below = ''): void {
  if (!existsSync(parent)) {
    return
  }
  for (const name of readdirSync(parent)) {
    const folder = join(parent, name, below)
    if (existsSync(folder)) {
      execFileSync('bash', ['-c', stopLeftAttempts(Object.values(SUPERVISORS), 'tmp/factory')], {
        cwd: folder,
        env: testEnv(),
      })
    }
  }
}
