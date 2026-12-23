import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { TestContext } from 'vitest'
import { type BernardCli, bernardCli } from './bernard-cli.ts'
import { type FakeClaude, fakeClaude } from './fake-claude.ts'
import { gitDir } from './git.ts'
import { type Overlay, type ScratchProject, scratchProject } from './scratch-project.ts'
import { timeoutDir } from './timeout.ts'
import { stopLeftAttemptsIn, tmuxDir } from './tmux.ts'

export interface CliProject extends ScratchProject, Omit<BernardCli, 'stopAll'> {
  claude: FakeClaude
  env: Record<string, string>
  withoutTmux: () => void
}

export function cliProject(overlay: Overlay, onTestFinished: TestContext['onTestFinished']): CliProject {
  const project = scratchProject(overlay)
  const claude = fakeClaude(join(project.root, 'claude'))
  const tmuxBin = join(project.root, 'tmux-bin')
  mkdirSync(tmuxBin, { recursive: true })
  writeFileSync(
    join(tmuxBin, 'tmux'),
    `#!/bin/sh\nif [ -e ${join(tmuxBin, 'gone')} ]; then exit 127; fi\nexec ${join(tmuxDir, 'tmux')} "$@"\n`,
  )
  chmodSync(join(tmuxBin, 'tmux'), 0o755)
  const env = {
    PATH: `${claude.bin}:${tmuxBin}:${gitDir}:/usr/local/bin:/usr/bin:/bin:${timeoutDir}`,
    HOME: project.root,
    CLAUDE_CODE_OAUTH_TOKEN: 'token',
  }
  const { stopAll, ...cli } = bernardCli(project.cwd, env)
  onTestFinished(async ({ task }) => {
    await stopAll()
    stopLeftAttemptsIn(join(project.cwd, 'tmp/factory/worktrees'))
    if (task.result?.state !== 'fail') {
      project.remove()
    }
  })
  return { ...project, ...cli, claude, env, withoutTmux: () => writeFileSync(join(tmuxBin, 'gone'), '') }
}
