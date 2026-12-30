import type { FeatureName } from '@bernard/contracts/ids'
import type { Exec } from '#cli/processes/process.ts'
import { RecordError } from '#cli/records/records.ts'
import { sleep } from '#cli/time.ts'
import { failureOf, git } from './git-exec.ts'

export const REMOTE = 'origin'

const REF_LOCK_TRIES = 10
const REF_LOCK_PAUSE_MS = 200

// Warning: `bernard status`, the viewer and a run fetch the same ref of one checkout: the fetch that loses the ref's lock finds it moved, and is no unreachable remote.
async function fetchRef(cwd: string, refspec: string): Promise<Exec> {
  for (let tries = 1; ; tries += 1) {
    const fetched = await git(cwd, ['fetch', '-q', REMOTE, refspec])
    if (fetched.code === 0 || !fetched.stderr.includes('cannot lock ref') || tries === REF_LOCK_TRIES) {
      return fetched
    }
    await sleep(REF_LOCK_PAUSE_MS)
  }
}

/**
 * A branch of a git directory, read with `git show` and `git ls-tree`. The clone of one feature holds only that
 * `feature`'s records as current: the rest of its branch is a stale copy of the remote's.
 */
export interface Source {
  cwd: string
  ref: string
  feature?: FeatureName
  cleared?: ReadonlySet<string>
}

export async function hasOrigin(cwd: string): Promise<boolean> {
  return (await git(cwd, ['remote', 'get-url', REMOTE])).code === 0
}

/**
 * Fetches the records branch of the project's remote into `cwd`, and names the ref that holds it. Undefined when the
 * project has no remote, or the remote has no such branch yet. A remote that cannot be reached is an error, never an
 * absent record.
 */
export async function fetchRecords(cwd: string, branch: string): Promise<Source | undefined> {
  if (!(await hasOrigin(cwd))) {
    return undefined
  }
  const ref = `refs/remotes/${REMOTE}/${branch}`
  const fetched = await fetchRef(cwd, `+refs/heads/${branch}:${ref}`)
  if (fetched.code === 0 && !fetched.timedOut) {
    return { cwd, ref }
  }
  if (fetched.stderr.includes("couldn't find remote ref")) {
    return undefined
  }
  throw new RecordError(`the records cannot be fetched from the project's remote \`${REMOTE}\`: ${failureOf(fetched)}`)
}
