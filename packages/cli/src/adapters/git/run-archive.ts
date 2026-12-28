import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { parseTraceLine } from '@bernard/contracts/record/trace'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import type { ArchiveGuard, Telemetry } from '@bernard/telemetry/telemetry'
import { findLeak, stageAndShow } from '#cli/runners/leaks.ts'
import { SecretLeakError } from '#cli/secrets.ts'
import { type Clone, commitStaged, discardWork, prepareClone, pushBranch } from './clone.ts'
import { bash, git, succeeded } from './git-exec.ts'

/** What a run's folder keeps that the archive takes: never `attempts/`, whose logs can quote anything a session read. */
const ARCHIVED = ['run.json', 'events.jsonl', 'machines.json']

async function copyRedacted(from: string, { to, guard }: { to: string; guard: ArchiveGuard }): Promise<boolean> {
  if (!existsSync(from)) {
    return false
  }
  await mkdir(dirname(to), { recursive: true })
  await writeFile(to, redacted(await readFile(from, 'utf8'), guard))
  return true
}

// Warning: a secret is redacted in the parsed values, never in the JSON text, where a quote, a backslash or a newline of
// the secret is escaped and a pattern could run from one line into the next ones.
function redacted(text: string, guard: ArchiveGuard): string {
  const whole = parsed(text)
  if (whole.ok) {
    return `${JSON.stringify(guard.redact(whole.value), null, text.trimEnd().includes('\n') ? 2 : undefined)}\n`
  }
  return text
    .split('\n')
    .map((line) => {
      const value = parsed(line)
      return value.ok ? JSON.stringify(guard.redact(value.value)) : String(guard.redact(line))
    })
    .join('\n')
}

function parsed(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    const value: unknown = JSON.parse(text)
    return { ok: true, value }
  } catch {
    return { ok: false }
  }
}

async function copyRun(from: string, { to, guard }: { to: string; guard: ArchiveGuard }): Promise<boolean> {
  await rm(to, { recursive: true, force: true })
  const copied = await Promise.all(
    ARCHIVED.map((name) => copyRedacted(join(from, name), { to: join(to, name), guard })),
  )
  const snapshots = existsSync(join(from, 'snapshots'))
    ? (await readdir(join(from, 'snapshots'))).filter((name) => name.endsWith('.json'))
    : []
  const snapshotsCopied = await Promise.all(
    snapshots.map((name) => copyRedacted(join(from, 'snapshots', name), { to: join(to, 'snapshots', name), guard })),
  )
  return [...copied, ...snapshotsCopied].some(Boolean)
}

export async function endOf(runDir: string): Promise<string | undefined> {
  const trace = existsSync(join(runDir, 'events.jsonl')) ? await readFile(join(runDir, 'events.jsonl'), 'utf8') : ''
  const events = trace.split('\n').flatMap((line) => parseTraceLine(line) ?? [])
  return events.findLast((event) => event.type === 'run.end')?.status
}

async function commitRun(
  clone: Clone,
  { run, feature, from, guard }: { run: string; feature: string; from: string; guard: ArchiveGuard },
): Promise<void> {
  if (!(await copyRun(from, { to: join(clone.dir, run), guard }))) {
    throw new Error(`${from} holds no trace to archive`)
  }
  const staged = await succeeded(bash(clone.dir, { script: stageAndShow(run) }))
  const [head = '', tree = ''] = staged.split('\n', 2)
  const leak = findLeak(staged, guard.scan)
  if (leak !== undefined) {
    throw new SecretLeakError(leak.file, leak.rule)
  }
  const committed = (await git(clone.dir, ['rev-parse', '-q', '--verify', 'HEAD^{tree}'])).stdout.trim()
  if (tree !== committed) {
    const status = (await endOf(from)) ?? 'unfinished'
    await commitStaged(clone.dir, { head, tree, message: `run ${run}: ${feature} ${status}` })
  }
}

/**
 * The JSON lines telemetry, and at the end of each run its archive on a branch of the project's remote, through a clone
 * of its own per feature under the scratch folder, apart from the records' and from every working copy: the run's
 * trace, machines and snapshots are committed under `<run>/`, redacted, and a leak in the staged files refuses the
 * commit. The attempts' logs are never archived. The commit is pushed when the project has a remote.
 */
export function createBranchTelemetry(
  { branch }: { branch: string },
  { root, scratch, dir }: { root: string; scratch: string; dir: string },
): Telemetry {
  const jsonl = jsonlTelemetry(dir)
  const clones = join(resolve(root, scratch), 'runs-archive')

  return {
    ...jsonl,
    start: (identity) => {
      const writer = jsonl.start(identity)
      const { run } = writer
      return {
        ...writer,
        archive: async (guard) => {
          const clone = await prepareClone({ root, dir: join(clones, identity.feature), branch })
          try {
            await commitRun(clone, { run, feature: identity.feature, from: join(dir, run), guard })
          } catch (error) {
            await discardWork(clone.dir)
            throw error
          }
          if (clone.hasOrigin) {
            await pushBranch(clone.dir, branch)
          }
          return true
        },
      }
    },
  }
}
