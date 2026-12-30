import type { ActorId } from '@bernard/contracts/actor-id'
import type { FactoryConfig } from '@bernard/contracts/config'
import type { FeatureName, TicketId } from '@bernard/contracts/ids'
import type { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import type { RecordLine } from '@bernard/orchestrator/record/layout'
import type { Secrets } from '#cli/secrets.ts'

export interface RecordCopy {
  path: string
  /** The clone of this machine that holds it, or the branch of the remote. */
  in: { clone: string; pushes: boolean } | { ref: string }
}

/** The reads of a feature's records, which a command that runs in a code working copy needs too. */
export interface RecordReads {
  /** Releases what the reads hold open, so that the process can end. */
  close: () => Promise<void>
  /** The actor's `log.jsonl`, as the records store holds it. Undefined when it has no record. */
  read: (actorId: ActorId) => Promise<string | undefined>
  /** The tickets of the feature that have a record. */
  tickets: (feature: FeatureName) => Promise<TicketId[]>
  features: () => Promise<FeatureName[]>
  /** Each feature's own log. */
  all: () => Promise<{ feature: FeatureName; record: string }[]>
  /** The handoff a step's attempt wrote, or an empty text when there is none. */
  readAttempt: (ref: AttemptRef) => Promise<string>
  /** Where the actor's log is read from, for a human to edit it. Undefined when the store keeps no file. */
  copyOf: (actorId: ActorId) => Promise<RecordCopy | undefined>
}

/**
 * The records port (ADR-0063): where the factory stores each feature's and ticket's `log.jsonl` and the files of its
 * attempts, apart from the code's branches.
 */
export interface RecordsPort extends RecordReads {
  /**
   * Redacts the line and appends it to the actor's `log.jsonl`, with the files `files` carries, a base64 tar of paths
   * from the working copy's root. A secret in a file or a file name refuses the write and stops the run. A write that
   * fails rejects.
   */
  append: (actorId: ActorId, record: { line: RecordLine; files?: string | undefined }) => Promise<void>
  /** Removes the feature's records, for a run that starts it again. A log never loses a line otherwise. */
  clear: (feature: FeatureName) => Promise<void>
  /** Waits for the pending writes, and fails when one did not land. */
  settled: () => Promise<void>
}

export interface RecordsContext {
  /** The project's checkout on this machine, as an absolute path. */
  root: string
  /** The project's git-ignored folder for working files, from its root. */
  scratch: string
  /** The project's features folder, where each record lives (IDR records-and-resume). */
  features: string
  secrets: Secrets
  /** The process's environment, where an adapter reads what it connects with. */
  env: Record<string, string | undefined>
  /** An error the run cannot go on after, such as a secret in a file. */
  onFatal: (error: Error) => void
}

/** Builds the records adapter the project's config names: the entry point wires it, so the port imports no adapter. */
export type CreateRecords = (config: FactoryConfig['adapters']['records'], context: RecordsContext) => RecordsPort

export type CreateRecordReads = (
  config: FactoryConfig['adapters']['records'],
  context: Pick<RecordsContext, 'root' | 'scratch' | 'features' | 'env'>,
) => RecordReads
