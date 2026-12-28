import { existsSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { RecordError } from '#cli/records/records.ts'
import { isMovedBase, LAND_ROUNDS } from '#cli/runners/push-scripts.ts'
import { bash, failureOf, git, succeeded } from './git-exec.ts'
import { fetchRecords, hasOrigin, REMOTE } from './remote.ts'

export interface Clone {
  dir: string
  hasOrigin: boolean
}

const IDENTITY_KEYS = ['user.name', 'user.email', 'user.signingkey', 'commit.gpgsign', 'gpg.format', 'gpg.program']

export const locatedUrl = (root: string, url: string) =>
  isAbsolute(url) || /^[a-z][a-z0-9+.-]*:\/\/|^[^/]+:/i.test(url) ? url : resolve(root, url)

async function createClone({ root, dir }: { root: string; dir: string }): Promise<void> {
  await mkdir(dirname(dir), { recursive: true })
  await succeeded(git(root, ['init', '-q', dir]))
  if (await hasOrigin(root)) {
    const url = (await succeeded(git(root, ['remote', 'get-url', REMOTE]))).trim()
    await succeeded(git(dir, ['remote', 'add', REMOTE, locatedUrl(root, url)]))
  }
  for (const key of IDENTITY_KEYS) {
    const value = await git(root, ['config', '--get', key])
    if (value.code === 0) {
      await succeeded(git(dir, ['config', key, value.stdout.trim()]))
    }
  }
}

/**
 * The feature's clone, apart from every working copy, on the records branch: it holds only that branch of the project's
 * remote, fetched each time the clone is prepared and brought forward to it, so that a write starts from the furthest
 * committed record. A branch neither local nor remote is unborn, so that its first record is a root commit.
 */
export async function prepareClone({
  root,
  dir,
  branch,
}: {
  root: string
  dir: string
  branch: string
}): Promise<Clone> {
  if (!existsSync(join(dir, '.git'))) {
    await createClone({ root, dir })
  }
  await removeStaleLocks(dir, branch)
  const remote = await fetchRecords(dir, branch)
  const local = `refs/heads/${branch}`
  if ((await git(dir, ['rev-parse', '-q', '--verify', local])).code !== 0) {
    await succeeded(
      remote === undefined
        ? git(dir, ['symbolic-ref', 'HEAD', local])
        : git(dir, ['checkout', '-q', '-B', branch, remote.ref]),
    )
  } else if (remote !== undefined) {
    await bringForward(dir, remote.ref)
  }
  return { dir, hasOrigin: await hasOrigin(dir) }
}

// Warning: only the process that holds the feature's lock prepares its clone, so a lock of git found there was left by a
// process killed in the middle of a commit: git never removes it, and refuses every write until it is gone.
async function removeStaleLocks(dir: string, branch: string): Promise<void> {
  const refs = ['HEAD', 'index', `refs/heads/${branch}`, `refs/remotes/${REMOTE}/${branch}`]
  await Promise.all(refs.map((ref) => rm(join(dir, '.git', `${ref}.lock`), { force: true })))
}

async function bringForward(dir: string, remoteRef: string): Promise<void> {
  if ((await git(dir, ['merge-base', '--is-ancestor', 'HEAD', remoteRef])).code === 0) {
    await succeeded(git(dir, ['reset', '-q', '--hard', remoteRef]))
    return
  }
  if ((await git(dir, ['merge-base', '--is-ancestor', remoteRef, 'HEAD'])).code === 0) {
    return
  }
  await discardWork(dir)
  const rebased = await git(dir, ['rebase', '-q', remoteRef])
  if (rebased.code !== 0) {
    await git(dir, ['rebase', '--abort'])
    throw new RecordError(`the local records cannot be rebased on the remote's: ${failureOf(rebased)}`)
  }
}

/** Puts the clone's working tree back on its branch: what a refused commit left behind is not committed by the next one. */
export async function discardWork(dir: string): Promise<void> {
  await git(dir, ['clean', '-fdxq'])
  await git(dir, ['reset', '-q', '--hard', 'HEAD'])
}

export async function committedLog(dir: string, log: string): Promise<string> {
  const shown = await git(dir, ['show', `HEAD:${log}`])
  return shown.code === 0 ? shown.stdout : ''
}

export async function writeLog(dir: string, { log, text }: { log: string; text: string }): Promise<void> {
  await mkdir(dirname(join(dir, log)), { recursive: true })
  await writeFile(join(dir, log), text)
}

export const unpack = (dir: string, { files, recordDir }: { files: string; recordDir: string }) =>
  succeeded(
    bash(dir, {
      script: `base64 -d | tar -x -C . --no-same-owner --no-same-permissions -- '${recordDir.replaceAll("'", "'\\''")}'`,
      stdin: files,
    }),
  )

export async function commitStaged(
  dir: string,
  { head, tree, message }: { head: string; tree: string; message: string },
): Promise<void> {
  const signs = (await git(dir, ['config', '--bool', 'commit.gpgsign'])).stdout.trim() === 'true'
  const unborn = !(await git(dir, ['rev-parse', '-q', '--verify', 'HEAD'])).stdout.trim()
  const commit = (
    await succeeded(
      git(dir, ['commit-tree', ...(signs ? ['-S'] : []), tree, ...(unborn ? [] : ['-p', head]), '-m', message]),
    )
  ).trim()
  await succeeded(git(dir, ['update-ref', '-m', message, 'HEAD', commit, ...(unborn ? [] : [head])]))
  await succeeded(git(dir, ['reset', '-q']))
}

/**
 * Pushes the branch, and when the remote says it moved, fetches, rebases on it and pushes again: every writer owns its
 * folder, so the rebase never conflicts. Any other refusal ends the push with git's message.
 */
export async function pushBranch(dir: string, branch: string): Promise<void> {
  for (let round = 0; round < LAND_ROUNDS; round++) {
    const pushed = await git(dir, ['push', '-q', REMOTE, `HEAD:refs/heads/${branch}`])
    if (pushed.code === 0 && !pushed.timedOut) {
      return
    }
    if (pushed.timedOut || !isMovedBase(pushed.stderr)) {
      throw new Error(failureOf(pushed))
    }
    const fetched = await git(dir, ['fetch', '-q', REMOTE, `+refs/heads/${branch}:refs/remotes/${REMOTE}/${branch}`])
    if (fetched.code !== 0) {
      throw new Error(failureOf(fetched))
    }
    const rebased = await git(dir, ['rebase', '-q', `refs/remotes/${REMOTE}/${branch}`])
    if (rebased.code !== 0) {
      await git(dir, ['rebase', '--abort'])
      throw new Error(failureOf(rebased))
    }
  }
  throw new Error(`${branch} moved ${LAND_ROUNDS} times while pushing`)
}

export async function removeFolder(dir: string, folder: string): Promise<boolean> {
  await succeeded(git(dir, ['rm', '-rq', '--ignore-unmatch', '--', folder]))
  return (await git(dir, ['diff', '--cached', '--quiet'])).code !== 0
}
