import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { DEFAULT_GRAPH } from '@bernard/contracts/pipeline'
import { render } from '@bernard/render/render'
import { loadTree } from '@bernard/render/sources'
import { isLessThan } from 'verkit'
import { loadTeamConfig } from '#cli/config.ts'
import { findConflicts, LOCK_FILE, type Lock, readLock, sha256, sortKeys } from '#cli/factory-lock.ts'
import { collectFiles, json, read, removeWithEmptyParents } from '#cli/generated-files.ts'
import { CORE_DIR, FACTORY_VERSION } from '#cli/package.ts'
import { assertModelsMapped, assertUpstreamSkills, checkDeliverySteps } from '#cli/rendered-output.ts'
import { TARGETS } from '#cli/targets.ts'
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
  coreDir?: string
}

export interface SyncReport {
  written: string[]
  deleted: string[]
  /** In check mode: every file that differs from what sync would write, or that sync would refuse to touch. */
  problems: string[]
  warnings: string[]
}

/** Renders core + overlay into the project's harness files (ADR-0003). */
export async function sync(options: SyncOptions): Promise<SyncReport> {
  return options.check
    ? syncOnce(options)
    : withSyncLock(syncLockPath(resolve(options.cwd)), { run: () => syncOnce(options) })
}

async function syncOnce({ cwd, check = false, coreDir = CORE_DIR }: SyncOptions): Promise<SyncReport> {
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

  const output = render({
    core: loadTree(coreDir, 'core'),
    overlay: loadTree(factoryDir, '.factory'),
    context: { project: config.project, paths: config.paths, harness: target.context },
    overrides: config.overrides,
  })

  assertModelsMapped(output, config)
  const skills = new Map(output.skills.map((skill) => [skill.name, skill]))
  assertUpstreamSkills(config, skills)
  const undeclared = checkDeliverySteps(config, skills)

  const { files, merged } = collectFiles(target.emit(output, config), root)

  const stale = Object.keys(previous?.files ?? {}).filter((path) => !files.has(path))
  const conflicts = findConflicts(
    { root, previous },
    { paths: [...files.keys()].filter((path) => !merged.has(path)), stale },
  )
  const lock: Lock = {
    factoryVersion: FACTORY_VERSION,
    harness: config.harness,
    files: sortKeys(Object.fromEntries([...files].map(([path, content]) => [path, sha256(content)]))),
    overrides: sortKeys(Object.fromEntries(output.overrides.map((o) => [`${o.kind}:${o.name}`, o.coreHash]))),
    defaultDelivery: sha256(JSON.stringify(DEFAULT_GRAPH)),
  }
  const lockText = json(lock)
  const warnings = syncWarnings({ config, previous }, { lock, undeclared })

  if (check) {
    const problems = checkProblems({ root, previous }, { files, stale, conflicts, lockText })
    return { written: [], deleted: [], problems, warnings }
  }

  if (conflicts.size > 0) {
    throw new SyncConflictError(
      [
        'bernard sync would overwrite or delete files it does not own:',
        ...[...conflicts.values()].map((conflict) => `  ${conflict}`),
        "Delete a file to take the core's version, or move it into .factory/ and declare an override (ADR-0010) to keep yours.",
      ].join('\n'),
    )
  }
  for (const [path, content] of files) {
    const absolute = join(root, path)
    if (read(absolute) === content) {
      continue
    }
    mkdirSync(dirname(absolute), { recursive: true })
    writeFileSync(absolute, content)
  }
  for (const path of stale) {
    removeWithEmptyParents(root, path)
  }
  writeFileSync(join(factoryDir, LOCK_FILE), lockText)

  return { written: [...files.keys()], deleted: stale, problems: [], warnings }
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
