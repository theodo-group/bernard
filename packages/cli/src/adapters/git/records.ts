import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { ActorRef } from '@bernard/contracts/actor-ref'
import { FeatureName } from '@bernard/contracts/ids'
import { type RecordLine, recordDir, recordLog } from '@bernard/orchestrator/record/layout'
import { messageOf } from '#cli/errors.ts'
import type { RecordsContext, RecordsPort } from '#cli/records/port.ts'
import { serialQueues } from '#cli/records/queue.ts'
import { findLeak, refuseLeak, stageAndShow } from '#cli/runners/leaks.ts'
import {
  type Clone,
  commitStaged,
  committedLog,
  discardWork,
  prepareClone,
  pushBranch,
  removeFolder,
  unpack,
  writeLog,
} from './clone.ts'
import { bash, git, succeeded } from './git-exec.ts'
import { recordMessage } from './record-message.ts'
import { readsOver } from './record-reads.ts'
import { fetchRecords, type Source } from './remote.ts'

/**
 * The records on a branch of the project's remote (ADR-0063), through one clone per feature under the scratch folder:
 * no working copy of the code ever holds the branch. A feature's commits and pushes run one after the other.
 */
export function createBranchRecords({ branch }: { branch: string }, context: RecordsContext): RecordsPort {
  const { root, features, secrets, onFatal } = context
  const clones = join(resolve(root, context.scratch), 'records')
  const prepared = new Map<FeatureName, Promise<Clone>>()
  const queue = serialQueues()
  const scheduled = new Set<FeatureName>()
  const failures = new Map<FeatureName, string>()

  const cloneOf = (feature: FeatureName): Promise<Clone> => {
    const existing = prepared.get(feature)
    if (existing !== undefined) {
      return existing
    }
    const made = prepareClone({ root, dir: join(clones, feature), branch })
    prepared.set(feature, made)
    made.catch(() => prepared.delete(feature))
    return made
  }

  const pushLater = (feature: FeatureName, { dir, hasOrigin }: Clone) => {
    if (!hasOrigin || scheduled.has(feature)) {
      return
    }
    scheduled.add(feature)
    void queue.run(feature, async () => {
      scheduled.delete(feature)
      try {
        await pushBranch(dir, branch)
        failures.delete(feature)
      } catch (error) {
        failures.set(feature, messageOf(error))
      }
    })
  }

  const local = async (feature?: FeatureName): Promise<Source[]> => {
    const names = feature === undefined ? await readdir(clones).catch(() => []) : [feature]
    return names
      .filter((name) => existsSync(join(clones, name, '.git')))
      .map((name) => ({ cwd: join(clones, name), ref: `refs/heads/${branch}`, feature: FeatureName.parse(name) }))
  }

  let fetching: Promise<Source | undefined> | undefined
  const remote = () =>
    (fetching ??= fetchRecords(root, branch).finally(() => {
      fetching = undefined
    }))

  const reads = readsOver({ features, branch }, { remote, local })

  const commitLine = async (
    clone: Clone,
    { actorRef, line, files }: { actorRef: ActorRef; line: RecordLine; files?: string | undefined },
  ) => {
    const { dir } = clone
    const log = recordLog(features, actorRef)
    const json = JSON.stringify(secrets.redact({ at: new Date().toISOString(), ...line }))
    try {
      if (files !== undefined && files !== '') {
        await unpack(dir, { files, recordDir: recordDir(features, actorRef) })
      }
      await writeLog(dir, { log, text: `${await committedLog(dir, log)}${json}\n` })
      const staged = await succeeded(bash(dir, { script: stageAndShow(recordDir(features, actorRef), log) }))
      const [head = '', tree = ''] = staged.split('\n', 2)
      const leak = findLeak(staged, secrets.scan)
      if (leak !== undefined) {
        refuseLeak(onFatal, leak)
      }
      await commitStaged(dir, { head, tree, message: recordMessage(actorRef, line) })
    } catch (error) {
      await discardWork(dir)
      throw error
    }
  }

  return {
    ...reads,

    async append(actorRef, { line, files }) {
      const clone = await cloneOf(actorRef.feature)
      await queue.run(actorRef.feature, async () => {
        await commitLine(clone, { actorRef, line, files })
        pushLater(actorRef.feature, clone)
      })
    },

    async clear(feature) {
      const clone = await cloneOf(feature)
      await queue.run(feature, async () => {
        try {
          if (!(await removeFolder(clone.dir, `${features}/${feature}/.pipeline`))) {
            return
          }
          const message = `chore(pipeline): clear the records of ${feature}`
          const tree = (await succeeded(git(clone.dir, ['write-tree']))).trim()
          const head = (await succeeded(git(clone.dir, ['rev-parse', 'HEAD']))).trim()
          await commitStaged(clone.dir, { head, tree, message })
        } catch (error) {
          await discardWork(clone.dir)
          throw error
        }
        if (clone.hasOrigin) {
          await pushBranch(clone.dir, branch)
          failures.delete(feature)
        }
      })
    },

    async settled() {
      await queue.idle()
      if (failures.size > 0) {
        const failed = [...failures].map(([feature, error]) => `${feature}: ${error}`).join('; ')
        throw new Error(`a record was committed but not pushed: ${failed}`)
      }
    },
  }
}
