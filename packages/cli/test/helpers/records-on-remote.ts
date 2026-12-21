import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const BRANCH = 'bernard/records'

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })

const orEmpty = (read: () => string): string => {
  try {
    return read()
  } catch {
    return ''
  }
}

/**
 * A file of the records of the project's feature: the furthest of the records branch of the project's remote and of the
 * clone the run keeps on this machine, whose push may still be in flight. trimmed, `undefined` when neither holds it.
 */
export function recordFile(cwd: string, path: string): string | undefined {
  const [, , feature = ''] = path.split('/')
  const remote = orEmpty(() => {
    git(cwd, 'fetch', '-q', 'origin', `+refs/heads/${BRANCH}:refs/remotes/origin/${BRANCH}`)
    return git(cwd, 'show', `origin/${BRANCH}:${path}`)
  })
  const local = orEmpty(() => git(join(cwd, 'tmp/factory/records', feature), 'show', `${BRANCH}:${path}`))
  const furthest = local.split('\n').length > remote.split('\n').length ? local : remote
  return furthest === '' ? undefined : furthest.trim()
}

/**
 * Commits files on the records branch of the project's remote, as the factory does: on top of what the branch holds, or
 * as its root commit.
 */
export function commitRecordsOnRemote(
  cwd: string,
  { files, message }: { files: Record<string, string>; message: string },
): void {
  const remote = git(cwd, 'remote', 'get-url', 'origin').trim()
  const dir = mkdtempSync(join(tmpdir(), 'bernard-records-'))
  const run = (...args: string[]) => git(dir, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args)
  run('init', '-q')
  run('remote', 'add', 'origin', remote)
  const fetched = orEmpty(
    () => run('fetch', '-q', 'origin', `+refs/heads/${BRANCH}:refs/remotes/origin/${BRANCH}`) || ' ',
  )
  if (fetched === '') {
    run('checkout', '-q', '--orphan', BRANCH)
  } else {
    run('checkout', '-q', '-B', BRANCH, `origin/${BRANCH}`)
  }
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  run('add', '-A')
  run('commit', '-q', '-m', message)
  run('push', '-q', 'origin', `HEAD:refs/heads/${BRANCH}`)
}

/** The subjects of the commits of the records branch, the newest first: the furthest of the remote's and this machine's clone of the feature. */
export function recordCommits(cwd: string, feature: string): string {
  const remote = orEmpty(() => {
    git(cwd, 'fetch', '-q', 'origin', `+refs/heads/${BRANCH}:refs/remotes/origin/${BRANCH}`)
    return git(cwd, 'log', '--format=%s', `origin/${BRANCH}`)
  })
  const local = orEmpty(() => git(join(cwd, 'tmp/factory/records', feature), 'log', '--format=%s', BRANCH))
  return (local.split('\n').length > remote.split('\n').length ? local : remote).trim()
}
