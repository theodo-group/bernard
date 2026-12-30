import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { ActorId } from '@bernard/contracts/actor-id'
import { FeatureName } from '@bernard/contracts/ids'
import {
  attemptDir,
  featureOfRecordLog,
  furthestRecord,
  recordLog,
  ticketOfRecordLog,
} from '@bernard/orchestrator/record/layout'
import type { RecordReads } from '#cli/records/port.ts'
import { git } from './git-exec.ts'
import { fetchRecords, hasOrigin, REMOTE, type Source } from './remote.ts'

async function show({ cwd, ref, cleared }: Source, path: string): Promise<string> {
  if (cleared?.has(path)) {
    return ''
  }
  const shown = await git(cwd, ['show', `${ref}:${path}`])
  return shown.code === 0 ? shown.stdout : ''
}

async function list({ cwd, ref, cleared }: Source, folder: string): Promise<string[]> {
  const listed = await git(cwd, ['ls-tree', '-r', '--name-only', '-z', ref, '--', folder])
  return listed.code === 0 ? listed.stdout.split('\0').filter((path) => path !== '' && !cleared?.has(path)) : []
}

// Warning: only what the clone's branch shares with the remote's tells a cleared file from one never pushed: its tracking
// ref alone moves with each fetch, and the remote's history also holds the files cleared before this clone wrote again.
async function withoutCleared(
  clone: Source,
  { remote, tracking, folder }: { remote: Source; tracking: string; folder: string },
): Promise<Source> {
  const merged = await git(clone.cwd, ['merge-base', clone.ref, tracking])
  if (merged.code !== 0) {
    return clone
  }
  const base = merged.stdout.trim()
  // Warning: a push can land after the remote was fetched: a remote that lacks the base is older, and clears nothing.
  if ((await git(remote.cwd, ['merge-base', '--is-ancestor', base, remote.ref])).code !== 0) {
    return clone
  }
  const [pushed, kept] = await Promise.all([list({ cwd: clone.cwd, ref: base }, folder), list(remote, folder)])
  const onRemote = new Set(kept)
  return { ...clone, cleared: new Set(pushed.filter((path) => !onRemote.has(path))) }
}

export const clonesDir = (root: string, scratch: string) => join(resolve(root, scratch), 'records')

/** The records branch of each feature's clone on this machine. */
export async function cloneSources(
  clones: string,
  { branch, feature }: { branch: string; feature?: FeatureName | undefined },
): Promise<Source[]> {
  const names = feature === undefined ? await readdir(clones).catch(() => []) : [feature]
  return names
    .filter((name) => existsSync(join(clones, name, '.git')))
    .map((name) => ({ cwd: join(clones, name), ref: `refs/heads/${branch}`, feature: FeatureName.parse(name) }))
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
  const ref = `${REMOTE}/${branch}`

  const gather = async (remote: Source | undefined, feature?: FeatureName): Promise<Gathered> => {
    const clones = await sources.local(feature)
    const local =
      remote === undefined
        ? clones
        : await Promise.all(clones.map((clone) => withoutCleared(clone, { remote, tracking: ref, folder: features })))
    return { remote, local }
  }

  const sourcesOf = async (feature?: FeatureName) => gather(await sources.remote(), feature)

  const everyOne = ({ remote, local }: Gathered) => [...(remote === undefined ? [] : [remote]), ...local]

  const furthestFrom = async ({ remote, local }: Gathered, actorId: ActorId) => {
    const path = recordLog(features, actorId)
    const [pushed, copies] = await Promise.all([
      remote === undefined ? '' : show(remote, path),
      Promise.all(local.map((source) => show(source, path))),
    ])
    const text = furthestRecord([pushed, ...copies.filter((copy) => copy.startsWith(pushed))])
    return { text, clone: text === pushed ? undefined : local[copies.indexOf(text)] }
  }

  const readFrom = async (from: Gathered, actorId: ActorId) => {
    const { text } = await furthestFrom(from, actorId)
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

  return {
    close: async () => {},

    async copyOf(actorId) {
      const { clone } = await furthestFrom(await sourcesOf(actorId.feature), actorId)
      return {
        path: recordLog(features, actorId),
        in: clone === undefined ? { ref } : { clone: clone.cwd, pushes: await hasOrigin(clone.cwd) },
      }
    },

    async read(actorId) {
      return readFrom(await sourcesOf(actorId.feature), actorId)
    },

    async tickets(feature) {
      const actorId = new ActorId(feature)
      const folder = `${features}/${feature}`
      const paths = (await Promise.all(everyOne(await sourcesOf(feature)).map((source) => list(source, folder)))).flat()
      return [...new Set(paths.flatMap((path) => ticketOfRecordLog(features, { actorId, path }) ?? []))]
    },

    async features() {
      return featuresFrom(everyOne(await sourcesOf()))
    },

    async all() {
      const remote = await sources.remote()
      const found = await featuresFrom(everyOne(await gather(remote)))
      const reads = await Promise.all(
        found.map(async (feature) => ({
          feature,
          record: await readFrom(await gather(remote, feature), new ActorId(feature)),
        })),
      )
      return reads.flatMap(({ feature, record }) => (record === undefined ? [] : [{ feature, record }]))
    },

    async readAttempt(ref) {
      const path = `${attemptDir(features, ref)}/handoff.json`
      for (const source of everyOne(await sourcesOf(ref.actorId.feature))) {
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
 * The records of the project at `root`, read with `git fetch` and `git show` only, making no clone: for a command that
 * runs in a code working copy, which may be a Coder workspace. The remote is fetched once, on the first read. The clones
 * of this machine count where they extend the remote, and are all a project with no remote has.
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
      local: (feature) => cloneSources(clonesDir(root, scratch), { branch, feature }),
    },
  )
}
