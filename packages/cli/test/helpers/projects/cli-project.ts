import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { TestContext } from 'vitest'
import { type FakeClaude, fakeClaude } from '#cli-test/helpers/fakes/claude.ts'
import { testEnv, tmuxDir } from '#cli-test/helpers/machine/test-env.ts'
import { stopLeftAttemptsIn } from '#cli-test/helpers/machine/tmux.ts'
import { type BernardCli, bernardCli } from '#cli-test/helpers/runs/bernard-cli.ts'
import { atTerminal, type Terminal } from '#cli-test/helpers/runs/terminal.ts'
import type { Overlay } from './git-project.ts'
import { type ScratchProject, scratchProject } from './scratch-project.ts'

const TICKET_PIPELINE = `{
  upstream: { start: 'plan', steps: { plan: { prompt: 'plan', onPass: 'tickets' }, tickets: { prompt: 'tickets', onPass: 'DELIVER' } } },
  downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } },
  delivery: { graphs: { ticket: { start: 'build', steps: { build: { prompt: 'build', onPass: 'ticket-report' }, 'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } } } } } },
}`

export function generatedFeatureOverlay(defaultPipeline?: string): Overlay {
  return {
    config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' } },${defaultPipeline === undefined ? '' : `\n  defaultPipeline: '${defaultPipeline}',`}
}
`,
    pipelines: `export default { pipelines: {
  feature: ${TICKET_PIPELINE},
  nightly: { feature: 'generated', ...${TICKET_PIPELINE} },
} }
`,
  }
}

export interface CliProject extends ScratchProject, Omit<BernardCli, 'stopAll'> {
  claude: FakeClaude
  env: Record<string, string>
  signals: string[]
  terminal: (args: string[], env?: Record<string, string>) => Terminal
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
    ...testEnv({ fakes: [claude.bin, tmuxBin] }),
    HOME: project.root,
    CLAUDE_CODE_OAUTH_TOKEN: 'token',
  }
  const pushedRecords = join(project.root, 'origin.git/refs/heads/bernard')
  mkdirSync(pushedRecords, { recursive: true })
  const { stopAll, ...cli } = bernardCli(project.cwd, env)
  const terminals: Terminal[] = []
  const terminal = (args: string[], extra: Record<string, string> = {}) => {
    const opened = atTerminal({ cwd: project.cwd, env: { ...env, ...extra } }, args)
    terminals.push(opened)
    return opened
  }
  onTestFinished(async ({ task }) => {
    for (const opened of terminals) {
      opened.close()
    }
    await stopAll()
    stopLeftAttemptsIn(join(project.cwd, 'tmp/factory/worktrees'))
    if (task.result?.state !== 'fail') {
      project.remove()
    }
  })
  return {
    ...project,
    ...cli,
    claude,
    env,
    signals: [join(project.root, 'claude'), pushedRecords],
    terminal,
    withoutTmux: () => writeFileSync(join(tmuxBin, 'gone'), ''),
  }
}
