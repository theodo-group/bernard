import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { DEFAULT_GRAPH } from '@bernard/contracts/pipeline/pipeline'
import { renderSkills } from '@bernard/render/render'
import { isLessThan } from 'verkit'
import { loadTeamConfig } from '#cli/config.ts'
import { findConflicts, LOCK_FILE, type Lock, readLock, sha256, sortKeys } from '#cli/overlay/factory-lock.ts'
import { collectFiles, json, read, releaseStale, removeWithEmptyParents } from '#cli/overlay/generated-files.ts'
import { promptContext } from '#cli/overlay/prompts.ts'
import { overlayReadme } from '#cli/overlay/readme.ts'
import { undeclaredHandoffs } from '#cli/overlay/rendered-output.ts'
import { TARGETS, UNMERGE } from '#cli/overlay/targets.ts'
import { upgradeNotice } from '#cli/overlay/upgrade.ts'
import { FACTORY_VERSION } from '#cli/package.ts'
import { syncLockPath, withSyncLock } from './lock.ts'
import { syncWarnings } from './warnings.ts'

/** Sync would overwrite or delete files it does not own: the lock doesn't list them, or they were edited by hand. */
export class SyncConflictError extends Error {
  override name = 'SyncConflictError'
}

/** A newer bernard than this one last synced the project: this one would take its generated files back. */
export class OutdatedFactoryError extends Error {
  override name = 'OutdatedFactoryError'
}

export interface SyncOptions {
  /** The project root, holding `.factory/`. */
  cwd: string
  /** Compare instead of writing. */
  check?: boolean
}

export interface SyncReport {
  written: string[]
  deleted: string[]
  /** In check mode: every file that differs from what sync would write, or that sync would refuse to touch. */
  problems: string[]
  warnings: string[]
  upgrade: string | undefined
}

/** Renders the skills the config declares into the project's harness files (IDR overlay-and-harness-rendering). */
export async function sync(options: SyncOptions): Promise<SyncReport> {
  return options.check
    ? syncOnce(options)
    : withSyncLock(syncLockPath(resolve(options.cwd)), { run: () => syncOnce(options) })
}

export function pendingUpgrade(cwd: string): string | undefined {
  return upgradeNotice(readLock(join(resolve(cwd), '.factory')))
}

async function syncOnce({ cwd, check = false }: SyncOptions): Promise<SyncReport> {
  const root = resolve(cwd)
  const factoryDir = join(root, '.factory')
  // Before the config, which a newer bernard may have written with fields this one does not know.
  const previous = readLock(factoryDir)
  if (previous !== undefined && isLessThan(FACTORY_VERSION, previous.factoryVersion)) {
    throw new OutdatedFactoryError(
      `.factory/ was last synced by bernard ${previous.factoryVersion}, and this one is ${FACTORY_VERSION}: run pnpm --dir .factory --ignore-workspace install`,
    )
  }
  const config = await loadTeamConfig(factoryDir)
  const target = TARGETS[config.harness]

  const output = renderSkills(config, promptContext(config))
  const undeclared = undeclaredHandoffs(config)

  const { files, merged } = collectFiles([...target.emit(output, config), overlayReadme()], root)

  const stale = Object.keys(previous?.files ?? {}).filter((path) => !files.has(path))
  const conflicts = findConflicts(
    { root, previous },
    { paths: [...files.keys()].filter((path) => !merged.has(path)), stale: stale.filter((path) => !(path in UNMERGE)) },
  )
  const lock: Lock = {
    factoryVersion: FACTORY_VERSION,
    harness: config.harness,
    files: sortKeys(Object.fromEntries([...files].map(([path, content]) => [path, sha256(content)]))),
    defaultDelivery: sha256(JSON.stringify(DEFAULT_GRAPH)),
  }
  const lockText = json(lock)
  const warnings = syncWarnings({ config, previous }, { lock, undeclared })
  const upgrade = upgradeNotice(previous)

  if (check) {
    const problems = checkProblems({ root, previous }, { files, stale, conflicts, lockText })
    return { written: [], deleted: [], problems, warnings, upgrade }
  }

  if (conflicts.size > 0) {
    throw new SyncConflictError(
      [
        'bernard sync would overwrite or delete files it does not own:',
        ...[...conflicts.values()].map((conflict) => `  ${conflict}`),
        'Delete a file to let bernard sync write it, or give your own file, skill or agent another name to keep it.',
      ].join('\n'),
    )
  }
  // Warning: read before the first write, so that a settings file it cannot read leaves nothing half synced.
  const { removed, rewritten } = releaseStale(root, stale)
  for (const [path, content] of files) {
    const absolute = join(root, path)
    if (read(absolute) === content) {
      continue
    }
    mkdirSync(dirname(absolute), { recursive: true })
    writeFileSync(absolute, content)
  }
  for (const path of removed) {
    removeWithEmptyParents(root, path)
  }
  for (const [path, content] of rewritten) {
    writeFileSync(join(root, path), content)
  }
  writeFileSync(join(factoryDir, LOCK_FILE), lockText)

  return { written: [...files.keys()], deleted: removed, problems: [], warnings, upgrade }
}

function checkProblems(
  { root, previous }: { root: string; previous: Lock | undefined },
  {
    files,
    stale,
    conflicts,
    lockText,
  }: { files: Map<string, string>; stale: string[]; conflicts: Map<string, string>; lockText: string },
): string[] {
  const lockProblem =
    previous !== undefined && previous.factoryVersion !== FACTORY_VERSION
      ? `.factory/${LOCK_FILE} was written by bernard ${previous.factoryVersion}, and this one is ${FACTORY_VERSION}`
      : `.factory/${LOCK_FILE} is out of date`
  return [
    ...conflicts.values(),
    ...[...files]
      .filter(([path, content]) => !conflicts.has(path) && read(join(root, path)) !== content)
      .map(([path]) => `${path} is ${existsSync(join(root, path)) ? 'out of date' : 'missing'}`),
    ...stale
      .filter((path) => !conflicts.has(path) && existsSync(join(root, path)))
      .map((path) => `${path} is no longer generated`),
    ...(read(join(root, '.factory', LOCK_FILE)) === lockText ? [] : [lockProblem]),
  ]
}
