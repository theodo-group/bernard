import type { FactoryConfig } from '@bernard/contracts/config'
import { inScope } from '@bernard/orchestrator/session/write-scope'
import { z } from 'zod'
import { git } from './git.ts'

const ChangedFileSchema = z.object({ path: z.string(), changedLines: z.number() })

export type ChangedFile = z.infer<typeof ChangedFileSchema>

export const FilesToReadSchema = z.object({ app: z.array(ChangedFileSchema), tests: z.array(ChangedFileSchema) })

/** The files each hygiene step has to read, those an earlier run left unread first. */
export type FilesToRead = z.infer<typeof FilesToReadSchema>

export const matchesAny = (path: string, globs: string[]) => globs.some((glob) => inScope(path, glob))

export async function changedFiles(cwd: string, from: string): Promise<ChangedFile[]> {
  const stat = await git(cwd, 'diff', '--numstat', '-z', '--no-renames', '--diff-filter=d', from, 'HEAD')
  return stat
    .split('\0')
    .filter((line) => line !== '')
    .map((line) => {
      const [added, deleted, ...path] = line.split('\t')
      return { path: path.join('\t'), changedLines: lines(added) + lines(deleted) }
    })
    .toSorted((a, b) => b.changedLines - a.changedLines)
}

export function filesToRead({
  changed,
  unread,
  globs,
}: {
  changed: ChangedFile[]
  unread: ChangedFile[]
  globs: Pick<FactoryConfig['maintenance'], 'app' | 'tests' | 'exclude'>
}): FilesToRead {
  const left = new Set(unread.map(({ path }) => path))
  const files = [...unread, ...changed.filter(({ path }) => !left.has(path))].filter(
    ({ path }) => !matchesAny(path, globs.exclude),
  )
  const tests = files.filter(({ path }) => matchesAny(path, globs.tests))
  return { app: files.filter((file) => matchesAny(file.path, globs.app) && !tests.includes(file)), tests }
}

// Git writes `-` for a binary file.
const lines = (count: string | undefined) => (count === undefined || count === '-' ? 0 : Number(count))
