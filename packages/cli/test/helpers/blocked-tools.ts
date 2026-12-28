import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const BLOCKED_TOOLS = ['claude', 'copilot', 'pi', 'gh', 'glab', 'az', 'coder', 'docker']

export interface BlockedTools {
  bin: string
  refuseCalls: () => void
}

export function blockTools(): BlockedTools {
  const dir = mkdtempSync(join(tmpdir(), 'bernard-blocked-tools-'))
  const bin = join(dir, 'bin')
  const calls = join(dir, 'calls')
  mkdirSync(bin)
  for (const tool of BLOCKED_TOOLS) {
    writeFileSync(
      join(bin, tool),
      `#!/bin/sh\necho "${tool} $* (in $PWD)" >> '${calls}'\necho "a test reached ${tool}, which it does not fake" >&2\nexit 1\n`,
      { mode: 0o755 },
    )
  }
  return {
    bin,
    refuseCalls: () => {
      if (existsSync(calls)) {
        throw new Error(
          `This file's tests reached tools they do not fake. Put a fake first on their PATH, with testEnv({ fakes: [dir] }):\n${readFileSync(calls, 'utf8')}`,
        )
      }
    },
  }
}

export const blockedTools = blockTools()
