import { cpSync, globSync } from 'node:fs'
import { join } from 'node:path'
import { insideBase } from '@bernard/contracts/path'
import type { RecordOwner } from '@bernard/orchestrator/record/layout'
import { exec } from '#cli/processes/process.ts'

// A ticket id read from a record must not lead the folder, which discard removes with --force, out of worktrees/.
export const worktreeName = ({ feature, ticket }: RecordOwner) =>
  ticket === undefined ? feature : `${feature}-${insideBase(ticket, 'the ticket')}`

export const worktreeOf = ({ root, scratch }: { root: string; scratch: string }, owner: RecordOwner) =>
  join(root, scratch, 'worktrees', worktreeName(owner))

/**
 * Copies into a new worktree the checkout's files that match the globs and that git ignores, such as `.env`: a
 * worktree only has the files its branch tracks. A tracked file is left alone, and so is the scratch folder.
 */
export async function copyIgnored(
  { root, scratch }: { root: string; scratch: string },
  { folder, globs }: { folder: string; globs: string[] },
): Promise<void> {
  if (globs.length === 0) {
    return
  }
  const matched = globSync(globs, { cwd: root }).filter((path) => path !== scratch && !path.startsWith(`${scratch}/`))
  if (matched.length === 0) {
    return
  }
  // check-ignore prints the paths git ignores, and exits 1 when it ignores none of them.
  const ignored = await exec('git', { args: ['check-ignore', '-z', '--stdin'], stdin: matched.join('\0'), cwd: root })
  for (const path of ignored.stdout.split('\0').filter(Boolean)) {
    cpSync(join(root, path), join(folder, path), { recursive: true })
  }
}
