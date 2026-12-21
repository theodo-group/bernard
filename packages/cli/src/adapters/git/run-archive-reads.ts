import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import type { FindRunArchive, RestoreRuns } from '#cli/run/archive.ts'
import { locatedUrl } from './clone.ts'
import { git, succeeded } from './git-exec.ts'
import { fetchRecords, hasOrigin, REMOTE, type Source } from './remote.ts'
import { endOf } from './run-archive.ts'

const RUN_NAME = /^[A-Za-z0-9][\w.-]*$/

async function archivedRuns(cwd: string, ref: string): Promise<Map<string, string>> {
  const listed = await succeeded(git(cwd, ['ls-tree', ref]))
  const runs = new Map<string, string>()
  for (const line of listed.split('\n')) {
    const found = /^040000 tree (\w+)\t(.+)$/.exec(line)
    if (found?.[1] !== undefined && found[2] !== undefined && RUN_NAME.test(found[2])) {
      runs.set(found[2], found[1])
    }
  }
  return runs
}

async function writeArchived(cwd: string, { ref, run, into }: { ref: string; run: string; into: string }) {
  const listed = await succeeded(git(cwd, ['ls-tree', '-r', '-z', '--name-only', ref, '--', `${run}/`]))
  // Warning: the branch is written by whoever can push to it: a name that leaves the run's folder is never written.
  const inside = `${resolve(into, run)}${sep}`
  const files = listed.split('\0').filter((file) => file !== '' && resolve(into, file).startsWith(inside))
  const trace = `${run}/events.jsonl`
  for (const file of [...files.filter((name) => name !== trace), ...files.filter((name) => name === trace)]) {
    const content = await succeeded(git(cwd, ['show', `${ref}:${file}`]))
    await mkdir(join(into, file, '..'), { recursive: true })
    await writeFile(join(into, file), content)
  }
}

/**
 * Restores the runs archived on the branch of the project's remote (see `createBranchTelemetry`) into the runs folder,
 * through a clone of its own under the scratch folder, bare and read-only: the branch is fetched, never pushed, and
 * only the runs that need it are read. A run needs it when its folder is missing or its trace holds no end; a run that
 * wrote its own end is left as it is, and so are the logs of its attempts. A project without a remote, or a remote
 * without the branch yet, has nothing to restore.
 */
export const findBranchRunArchive: FindRunArchive = (telemetry, { root, scratch, into }) => {
  if (telemetry.type !== 'branch') {
    return undefined
  }
  const { branch } = telemetry
  const dir = join(resolve(root, scratch), 'runs-archive', 'view')
  return { restore: restoreFrom(branch, { root, dir, into }), from: `the runs archived on the branch ${branch}` }
}

async function fetchArchive(branch: string, { root, dir }: { root: string; dir: string }): Promise<Source | undefined> {
  if (!(await hasOrigin(root))) {
    return undefined
  }
  await mkdir(dir, { recursive: true })
  await succeeded(git(dir, ['init', '-q', '--bare']))
  const url = (await succeeded(git(root, ['remote', 'get-url', REMOTE]))).trim()
  await succeeded(git(dir, ['config', `remote.${REMOTE}.url`, locatedUrl(root, url)]))
  return fetchRecords(dir, branch)
}

const holdsEnd = async (local: string) => existsSync(local) && (await endOf(local)) !== undefined

function restoreFrom(branch: string, { root, dir, into }: { root: string; dir: string; into: string }): RestoreRuns {
  const unfinished = new Map<string, string>()
  return async () => {
    const source = await fetchArchive(branch, { root, dir })
    if (source === undefined) {
      return
    }
    const failures: unknown[] = []
    for (const [run, tree] of await archivedRuns(dir, source.ref)) {
      const local = join(into, run)
      if ((await holdsEnd(local)) || (unfinished.get(run) === tree && existsSync(local))) {
        continue
      }
      const restored = writeArchived(dir, { ref: source.ref, run, into }).then(() => holdsEnd(local))
      const ended = await restored.catch((error: unknown) => {
        failures.push(error)
        return true
      })
      if (!ended) {
        unfinished.set(run, tree)
      }
    }
    if (failures.length > 0) {
      throw failures[0]
    }
  }
}
