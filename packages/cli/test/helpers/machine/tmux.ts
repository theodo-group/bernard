import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { stopLeftAttempts } from '#cli/runners/supervised-attempt.ts'
import { SUPERVISORS } from './supervisors.ts'
import { testEnv, tmuxDir } from './test-env.ts'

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

export class Tmux {
  private readonly dir: string
  private readonly env: Record<string, string>

  constructor(dir: string, env: Record<string, string>) {
    this.dir = dir
    this.env = env
  }

  exec(...words: string[]): string {
    return execFileSync(join(tmuxDir, 'tmux'), ['-S', join(this.dir, 'socket'), ...words], {
      encoding: 'utf8',
      env: { ...this.env, SHELL: '/bin/sh', TERM: 'xterm-256color' },
    })
  }

  capturePane(): string {
    return this.exec('capture-pane', '-p', '-J', '-S', '-', '-t', 'bernard').trimEnd()
  }

  close(): void {
    try {
      this.exec('kill-server')
    } catch {}
    rmSync(this.dir, { recursive: true, force: true })
  }
}
