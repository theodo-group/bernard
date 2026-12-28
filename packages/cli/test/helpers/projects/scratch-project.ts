import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { git } from '#cli-test/helpers/machine/git.ts'
import { initRepo, type Overlay, overlayFiles, pushToNewRemote } from './git-project.ts'

export interface ScratchProject {
  root: string
  cwd: string
  git: (...args: string[]) => string
  remove: () => void
}

export function scratchProject(overlay: Overlay): ScratchProject {
  const root = tempFolder('factory-scratch-')
  const cwd = join(root, 'project')
  initRepo(cwd, { ...overlayFiles(overlay), '.gitignore': 'tmp/\n' })
  pushToNewRemote(cwd, join(root, 'origin.git'))
  return {
    root,
    cwd,
    git: (...args) => git(cwd, ...args),
    remove: () => rmSync(root, { recursive: true, force: true, maxRetries: 3 }),
  }
}
