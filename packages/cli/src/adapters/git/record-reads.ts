import type { FeatureName } from '@bernard/contracts/ids'
import {
  attemptDir,
  featureOfRecordLog,
  furthestRecord,
  type RecordOwner,
  recordLog,
  ticketOfRecordLog,
} from '@bernard/orchestrator/record/layout'
import type { RecordReads } from '#cli/records/port.ts'
import { git } from './git-exec.ts'
import { clonesFolder, localClones } from './local-clones.ts'
import { fetchRecords, REMOTE, type Source } from './remote.ts'

async function show({ cwd, ref }: Source, path: string): Promise<string> {
  const shown = await git(cwd, ['show', `${ref}:${path}`])
  return shown.code === 0 ? shown.stdout : ''
}

async function list({ cwd, ref }: Source, folder: string): Promise<string[]> {
  const listed = await git(cwd, ['ls-tree', '-r', '--name-only', '-z', ref, '--', folder])
  return listed.code === 0 ? listed.stdout.split('\0').filter((path) => path !== '') : []
}

/** Where the records are read from: the remote's branch, fetched once per call, and the copies on this machine. */
interface RecordSources {
  remote: () => Promise<Source | undefined>
  local: (feature?: FeatureName) => Promise<Source[]>
}

interface Gathered {
  remote: Source | undefined
  local: Source[]
}

export function readsOver(
  { features, branch }: { features: string; branch: string },
  sources: RecordSources,
): RecordReads {
  const gather = async (remote: Source | undefined, feature?: FeatureName): Promise<Gathered> => ({
    remote,
    local: await sources.local(feature),
  })

  const sourcesOf = async (feature?: FeatureName) => gather(await sources.remote(), feature)

  const everyOne = ({ remote, local }: Gathered) => [...(remote === undefined ? [] : [remote]), ...local]

  const readFrom = async ({ remote, local }: Gathered, owner: RecordOwner) => {
    const path = recordLog(features, owner)
    const [pushed, copies] = await Promise.all([
      remote === undefined ? '' : show(remote, path),
      Promise.all(local.map((source) => show(source, path))),
    ])
    const text = furthestRecord([pushed, ...copies.filter((copy) => copy.startsWith(pushed))])
    return text.trim() === '' ? undefined : text
  }

  const featuresFrom = async (from: Source[]): Promise<FeatureName[]> => {
    const found = await Promise.all(
      from.map(async (source) => {
        const names = (await list(source, features)).flatMap((path) => featureOfRecordLog(features, path) ?? [])
        return names.filter((name) => source.feature === undefined || source.feature === name)
      }),
    )
    return [...new Set(found.flat())]
  }

  const ref = `${REMOTE}/${branch}`

  return {
    close: async () => {},

    copyOf: (owner) => ({ path: recordLog(features, owner), refs: [ref] }),

    async read(owner) {
      return readFrom(await sourcesOf(owner.feature), owner)
    },

    async tickets(feature) {
      const folder = `${features}/${feature}`
      const paths = (await Promise.all(everyOne(await sourcesOf(feature)).map((source) => list(source, folder)))).flat()
      return [...new Set(paths.flatMap((path) => ticketOfRecordLog(features, { feature, path }) ?? []))]
    },

    async features() {
      return featuresFrom(everyOne(await sourcesOf()))
    },

    async all() {
      const remote = await sources.remote()
      const found = await featuresFrom(everyOne(await gather(remote)))
      const reads = await Promise.all(
        found.map(async (feature) => ({ feature, record: await readFrom(await gather(remote, feature), { feature }) })),
      )
      return reads.flatMap(({ feature, record }) => (record === undefined ? [] : [{ feature, record }]))
    },

    async readAttempt(owner, attempt) {
      const path = `${attemptDir(features, { owner, ...attempt })}/handoff.json`
      for (const source of everyOne(await sourcesOf(owner.feature))) {
        const text = await show(source, path)
        if (text !== '') {
          return text
        }
      }
      return ''
    },
  }
}

/**
 * The records of the project at `root`, read with `git fetch` and `git show` only, making no clone: for a command
 * that runs in a code working copy, which may be a Coder workspace. The remote is fetched once, on the first read, and a
 * clone a run left on this machine counts where it extends the remote.
 */
export function createBranchRecordReads(
  { branch }: { branch: string },
  { root, scratch, features }: { root: string; scratch: string; features: string },
): RecordReads {
  let fetched: Promise<Source | undefined> | undefined
  return readsOver(
    { features, branch },
    {
      remote: () => (fetched ??= fetchRecords(root, branch)),
      local: localClones({ clones: clonesFolder({ root, scratch }), branch }),
    },
  )
}
