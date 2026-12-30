/**
 * The telemetry port (IDR ports-and-adapters, IDR telemetry-and-viewer): what a run shows whoever follows it. `bernard run` writes a run's
 * trace, machines, snapshots and attempt logs through it, and the viewer reads them back through it, never from
 * the files an adapter happens to keep.
 */

import type { AttemptId } from '@bernard/contracts/ids'
import type { Machines } from '@bernard/contracts/record/machines'
import type { RunIdentity } from '@bernard/contracts/record/run-identity'
import type { Snapshot } from '@bernard/contracts/record/snapshot'

/**
 * A run's growing stream of lines: its trace, or an attempt's readable log or raw output. An `attempt-log` line is
 * stored as `<ISO time> <line>` (`2026-11-27T10:00:00.000Z → Bash ls`), the time `append` wrote it at; `splitStamp`
 * reads it back, and a line without that prefix is unstamped. The trace and `attempt-output` lines are stored as given.
 */
export type RunStream = { kind: 'trace' } | { kind: 'attempt-log' | 'attempt-output'; attempt: AttemptId }

/** The run's secrets, for an archive that leaves the machine: what it redacts, and what it refuses to commit. */
export interface ArchiveGuard {
  /** A copy of the JSON value with every secret in its strings replaced by a placeholder that names it. */
  redact: (value: unknown) => unknown
  /** The names of the rules that match the text, never the matched text. */
  scan: (text: string) => string[]
}

/** One run, as `bernard run` writes it. */
export interface RunWriter {
  /** The run's id, which the viewer lists it by. */
  readonly run: string
  /** Where the adapter keeps the run, for the line that tells a human where to follow it. */
  readonly location: string
  /** Appends one line to one of the run's streams. */
  append: (stream: RunStream, line: string) => void
  /** The pipeline's machines, written once when the run starts. */
  machines: (machines: Machines) => void
  /** An actor's latest snapshot, replacing the one before. */
  snapshot: (actor: string, snapshot: Snapshot) => void
  /** Archives the run where it outlives its host, once the run has written its end. Resolves true once archived, false when the adapter archives nothing; rejects when the archive fails. */
  archive: (guard: ArchiveGuard) => Promise<boolean>
  /** Flushes and releases what the adapter holds, once the run has written its last line. It ends nothing by itself. */
  close: () => Promise<void>
}

/** A run, its identity, and when it last wrote anything: its identity, its trace, a snapshot or an attempt's output. */
export type RunActivity = RunIdentity & {
  run: string
  updatedAt: string
}

export interface Telemetry {
  /** Starts a new run, and keeps its identity right away, before any other write. */
  start: (identity: RunIdentity) => RunWriter
  /** The runs that kept an identity, newest first, with the time of each one's last write. */
  runs: () => Promise<RunActivity[]>
  /** A stream's lines so far. Undefined when the run has no such stream. */
  read: (run: string, stream: RunStream) => Promise<string[] | undefined>
  /**
   * A stream's lines, from its first, then each one appended until `signal` aborts. A stream not written yet, such
   * as the log of an attempt that just started, is waited for. Undefined when a name could not be a run's.
   */
  follow: (run: string, options: { stream: RunStream; signal: AbortSignal }) => AsyncIterable<string> | undefined
  /** The run's machines. Undefined when it wrote none. */
  machines: (run: string) => Promise<Machines | undefined>
  /** Each actor's latest snapshot, by actor. */
  snapshots: (run: string) => Promise<Record<string, Snapshot>>
}
