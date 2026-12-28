import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { git } from '#cli-test/helpers/machine/git.ts'

export interface Overlay {
  config: string
  pipelines?: string
}

export const overlayFiles = ({ config, pipelines }: Overlay): Record<string, string> => ({
  '.factory/factory.config.ts': config,
  ...(pipelines !== undefined && { '.factory/pipelines.ts': pipelines }),
})

export function writeFiles(root: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
}

/** Commits the files on the `main` of a new repository. */
export function initRepo(root: string, files: Record<string, string>): void {
  writeFiles(root, files)
  git(root, 'init', '-q', '-b', 'main')
  // The run commits its records in this repository: a machine without a git identity, such as the CI, needs one here.
  git(root, 'config', 'user.name', 'Bernard')
  git(root, 'config', 'user.email', 'bernard@example.com')
  git(root, 'add', '-A')
  git(root, 'commit', '-q', '-m', 'init')
}

/** Makes `remote` a bare repository, the `origin` of the repository, and pushes `main` to it. */
export function pushToNewRemote(root: string, remote: string): void {
  git(root, 'init', '-q', '--bare', '-b', 'main', remote)
  git(root, 'remote', 'add', 'origin', remote)
  git(root, 'push', '-q', '-u', 'origin', 'main')
}
