import { randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, renameSync, utimesSync, writeFileSync } from 'node:fs'
import { open, readdir, readFile, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseJson } from '@bernard/contracts/json'
import { MachinesSchema } from '@bernard/contracts/record/machines'
import { identityOfRunStart, type RunIdentity, RunIdentitySchema } from '@bernard/contracts/record/run-identity'
import { SnapshotSchema } from '@bernard/contracts/record/snapshot'
import { stampLine } from './log-stamp.ts'
import type { RunActivity, RunStream, RunWriter, Telemetry } from './telemetry.ts'

/** A run, workspace or attempt name: one path segment, never `.`, `..` or hidden. */
const NAME = /^(?!\.)[\w.-]+$/

const POLL_MS = 700

/**
 * The default telemetry adapter (IDR ports-and-adapters): each run in its own folder of `dir`, named after the time it started and a
 * random suffix, and created when the run starts. Every write touches the folder. The run's last activity is the later
 * of the folder's and the trace's modification times, so a trace edited by hand counts as a write. A folder without a
 * valid `run.json` is a run only when its trace holds the `run.start` line of an older Bernard (ADR-0075).
 *
 * - `run.json`: the run's identity, written before anything else;
 * - `events.jsonl`: the trace, one event per line;
 * - `machines.json`, and `snapshots/<actor>.json`, each actor's latest snapshot;
 * - `attempts/<where>/<name>.log`, an attempt's readable log, each line stamped with its write time, and `<name>.jsonl`, its raw output.
 */
export function jsonlTelemetry(dir: string): Telemetry {
  /** A file of a run, from names that may come from a URL; undefined when one could escape the run's folder. */
  const fileOf = (run: string, stream: RunStream): string | undefined => {
    if (stream.kind === 'trace') {
      return NAME.test(run) ? join(dir, run, 'events.jsonl') : undefined
    }
    const names = [run, ...stream.attempt.split('/')]
    if (names.length !== 3 || !names.every((name) => NAME.test(name))) {
      return undefined
    }
    return `${join(dir, run, 'attempts', ...names.slice(1))}${stream.kind === 'attempt-log' ? '.log' : '.jsonl'}`
  }

  return {
    start: (identity) => {
      const run = newRun()
      const write = (file: string, writeFile: () => void) => {
        mkdirSync(dirname(file), { recursive: true })
        writeFile()
        const now = new Date()
        utimesSync(join(dir, run), now, now)
      }
      // A reader polls the snapshots: each one is written aside, then renamed over the last, never read half-written.
      const replace = (file: string, content: string) =>
        write(file, () => {
          writeFileSync(`${file}.tmp`, content)
          renameSync(`${file}.tmp`, file)
        })
      try {
        replace(join(dir, run, 'run.json'), JSON.stringify(identity))
      } catch {
        // An unwritable folder must not stop the run: its first trace line fails too, and says so once. The run is not listed.
      }
      const writer: RunWriter = {
        run,
        location: join(dir, run),
        append: (stream, line) => {
          const file = fileOf(run, stream)
          if (file === undefined) {
            throw new Error(`not an attempt name: ${JSON.stringify(stream)}`)
          }
          const at = new Date()
          const text =
            stream.kind === 'attempt-log'
              ? line
                  .split('\n')
                  .map((part) => stampLine(part, at))
                  .join('\n')
              : line
          write(file, () => appendFileSync(file, `${text}\n`))
        },
        machines: (machines) => replace(join(dir, run, 'machines.json'), JSON.stringify(machines)),
        snapshot: (actor, snapshot) => {
          if (!NAME.test(actor)) {
            throw new Error(`not an actor name: ${actor}`)
          }
          replace(join(dir, run, 'snapshots', `${actor}.json`), JSON.stringify(snapshot, null, 2))
        },
        archive: () => Promise.resolve(false),
        close: () => Promise.resolve(),
      }
      return writer
    },

    runs: async () => {
      if (!existsSync(dir)) {
        return []
      }
      const names = (await readdir(dir))
        .filter((run) => NAME.test(run))
        .sort()
        .reverse()
      const runs = await Promise.all(
        names.map(async (run): Promise<RunActivity | undefined> => {
          const trace = join(dir, run, 'events.jsonl')
          const identity = (await identityOf(join(dir, run, 'run.json'))) ?? (await identityOfTrace(trace))
          if (identity === undefined) {
            return undefined
          }
          const times = await Promise.all([stat(join(dir, run)), ...(existsSync(trace) ? [stat(trace)] : [])])
          return { ...identity, run, updatedAt: new Date(Math.max(...times.map((time) => time.mtimeMs))).toISOString() }
        }),
      )
      return runs.filter((run) => run !== undefined)
    },

    read: async (run, stream) => {
      const file = fileOf(run, stream)
      if (file === undefined || !existsSync(file)) {
        return undefined
      }
      return linesOf(await readFile(file, 'utf8'))
    },

    follow: (run, { stream, signal }) => {
      const file = fileOf(run, stream)
      return file === undefined ? undefined : tail(file, signal)
    },

    machines: async (run) => {
      const file = NAME.test(run) ? join(dir, run, 'machines.json') : undefined
      return file && existsSync(file)
        ? parseJson(MachinesSchema, { text: await readFile(file, 'utf8'), file })
        : undefined
    },

    snapshots: async (run) => {
      const folder = NAME.test(run) ? join(dir, run, 'snapshots') : undefined
      if (folder === undefined || !existsSync(folder)) {
        return {}
      }
      const names = (await readdir(folder)).filter((name) => name.endsWith('.json'))
      return Object.fromEntries(
        await Promise.all(
          names.map(async (name) => [
            name.slice(0, -'.json'.length),
            parseJson(SnapshotSchema, { text: await readFile(join(folder, name), 'utf8'), file: join(folder, name) }),
          ]),
        ),
      )
    },
  }
}

/**
 * A new run's name, the UTC time it starts and a random suffix, as `20261028-145625185-3f9a1c`: names sort by start, and
 * runs that start at once on machines that do not see each other's folders share the archive's branch and the viewer's
 * folder.
 */
function newRun(): string {
  const iso = new Date().toISOString()
  const stamp = `${iso.slice(0, 10).replaceAll('-', '')}-${iso.slice(11, 23).replace(/[:.]/g, '')}`
  return `${stamp}-${randomBytes(3).toString('hex')}`
}

/** A run's identity, undefined when its file is missing or invalid: one broken folder must not hide the others. */
async function identityOf(file: string): Promise<RunIdentity | undefined> {
  try {
    return parseJson(RunIdentitySchema, { text: await readFile(file, 'utf8'), file })
  } catch {
    return undefined
  }
}

async function identityOfTrace(file: string): Promise<RunIdentity | undefined> {
  try {
    return identityOfRunStart(linesOf(await readFile(file, 'utf8')))
  } catch {
    return undefined
  }
}

const linesOf = (text: string) => text.split('\n').filter(Boolean)

/** A growing file's lines, from its first, until `signal` aborts. A file that does not exist yet is waited for. */
async function* tail(file: string, signal: AbortSignal): AsyncGenerator<string> {
  let offset = 0
  let partial = ''
  // A read can end inside a character that a writer has not finished appending.
  const decoder = new StringDecoder('utf8')
  while (!signal.aborted) {
    const read = await readFrom(file, offset)
    offset += read.length
    const lines = (partial + decoder.write(read)).split('\n')
    partial = lines.pop() ?? ''
    yield* lines
    await sleep(POLL_MS, undefined, { signal }).catch(() => undefined)
  }
}

// Warning: a run mirror rewrites the file whole while it is followed, so between its size and its read the file can
// be gone or shorter: only the bytes read are kept. The offset holds only because each rewrite starts with the lines
// already read.
async function readFrom(file: string, offset: number): Promise<Buffer> {
  try {
    const size = (await stat(file)).size
    if (size <= offset) {
      return Buffer.alloc(0)
    }
    const handle = await open(file, 'r')
    try {
      const buffer = Buffer.alloc(size - offset)
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset)
      return buffer.subarray(0, bytesRead)
    } finally {
      await handle.close()
    }
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return Buffer.alloc(0)
    }
    throw error
  }
}
