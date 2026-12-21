import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export interface ScratchProject {
  root: string
  cwd: string
  git: (...args: string[]) => string
  remove: () => void
}

export interface Overlay {
  config: string
  pipelines?: string
}

export function scratchProject(overlay: Overlay): ScratchProject {
  const root = mkdtempSync(join(tmpdir(), 'factory-scratch-'))
  const cwd = join(root, 'project')
  seed(overlay, root)
  const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
  return { root, cwd, git, remove: () => rmSync(root, { recursive: true, force: true, maxRetries: 3 }) }
}

function seed(overlay: Overlay, root: string): void {
  const cwd = join(root, 'project')
  const origin = join(root, 'origin.git')
  mkdirSync(join(cwd, '.factory'), { recursive: true })
  writeFileSync(join(cwd, '.factory/factory.config.ts'), overlay.config)
  if (overlay.pipelines !== undefined) {
    writeFileSync(join(cwd, '.factory/pipelines.ts'), overlay.pipelines)
  }
  writeFileSync(join(cwd, '.gitignore'), 'tmp/\n')
  const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main')
  // The run commits its records in this repository: a machine without a git identity, such as the CI, needs one here.
  git('config', 'user.name', 'Bernard')
  git('config', 'user.email', 'bernard@example.com')
  git('add', '-A')
  git('commit', '-q', '-m', 'init')
  git('init', '-q', '--bare', origin)
  git('remote', 'add', 'origin', origin)
  git('push', '-q', 'origin', 'main')
}
