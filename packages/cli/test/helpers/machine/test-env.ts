import { execFileSync } from 'node:child_process'
import { symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { blockedTools } from './blocked-tools.ts'
import { gitDir } from './git.ts'
import { timeoutDir } from './timeout.ts'

// WARNING: a folder of tmux alone: the one the machine has it in, such as /usr/bin, also holds the tools the tests block.
export const tmuxDir = tempFolder('bernard-tmux-')
symlinkSync(execFileSync('bash', ['-c', 'command -v tmux'], { encoding: 'utf8' }).trim(), join(tmuxDir, 'tmux'))

export function testEnv({ fakes = [] }: { fakes?: string[] } = {}): { PATH: string } {
  return {
    PATH: [...fakes, blockedTools.bin, gitDir, tmuxDir, '/usr/local/bin', '/usr/bin', '/bin', timeoutDir].join(':'),
  }
}
