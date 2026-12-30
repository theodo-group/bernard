// What the viewer's API returns of the runs, read through the project's telemetry (IDR telemetry-and-viewer).
import type { Telemetry } from '@bernard/telemetry/telemetry'

export type Machines = NonNullable<Awaited<ReturnType<Telemetry['machines']>>>

/**
 * The factory that serves the viewer: its version is the package's, unknown when the server was handed none, and
 * `user` the name of the person who serves it, none when the server was handed none.
 */
export interface Factory {
  version?: string | undefined
  user?: string | undefined
}

/** A subagent an attempt launched, read from the attempt's raw stream. */
export interface Subagent {
  agent: string
  task: string
  status: 'running' | 'completed' | 'failed' | (string & {})
  tokens?: number
  durationMs?: number
  toolUses?: number
  /** The files it wrote, such as a reviewer's report. */
  writes: string[]
}

/** Each actor's latest snapshot: `status`, `value` and `context`. */
export type Snapshots = Awaited<ReturnType<Telemetry['snapshots']>>
