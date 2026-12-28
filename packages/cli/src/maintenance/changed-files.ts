import type { FactoryConfig } from '@bernard/contracts/config'
import { inScope } from '@bernard/orchestrator/session/write-scope'
import { emptyTree, git } from './git.ts'

/** The files the hygiene tickets have to read, by path. */
export type FilesToRead = { app: string[]; tests: string[] }

export const matchesAny = (path: string, globs: string[]) => globs.some((glob) => inScope(path, glob))

export async function changedFiles(cwd: string, from: string): Promise<string[]> {
  const names = await git(cwd, 'diff', '--name-only', '-z', '--no-renames', '--diff-filter=d', from, 'HEAD')
  return names.split('\0').filter((path) => path !== '')
}

export async function linesOfFiles(cwd: string): Promise<Map<string, number>> {
  const stat = await git(cwd, 'diff', '--numstat', '-z', '--no-renames', await emptyTree(cwd), 'HEAD')
  return new Map(
    stat
      .split('\0')
      .filter((line) => line !== '')
      .map((line) => {
        const [added, , ...path] = line.split('\t')
        // Git writes `-` for a binary file.
        return [path.join('\t'), added === '-' ? 0 : Number(added)]
      }),
  )
}

export function filesToRead(
  paths: string[],
  globs: Pick<FactoryConfig['maintenance'], 'app' | 'tests' | 'exclude'>,
): FilesToRead {
  const files = [...new Set(paths)].filter((path) => !matchesAny(path, globs.exclude)).toSorted()
  const tests = files.filter((path) => matchesAny(path, globs.tests))
  return { app: files.filter((path) => matchesAny(path, globs.app) && !tests.includes(path)), tests }
}
