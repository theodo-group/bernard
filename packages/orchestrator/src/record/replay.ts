import { type FeatureName, TicketId } from '@bernard/contracts/ids'
import type { Pipeline } from '@bernard/contracts/pipeline/pipeline'
import type { Actor } from 'xstate'
import { messageOf } from '#orchestrator/error-message.ts'
import type { createFeatureMachine } from '#orchestrator/feature.ts'
import type { AppendRecord } from '#orchestrator/ports.ts'
import type { Records } from '#orchestrator/records.ts'
import type { StepRequest } from '#orchestrator/step/step.ts'
import type { RecordLine } from './layout.ts'

export const FEATURE = 'feature'

export const parked = () => new Promise<never>(() => {})

export type StepAt = Pick<StepRequest, 'step' | 'attempt'>

export interface RecordReplay {
  feature: FeatureName
  pipeline: Pipeline
  observing: boolean
  actor: () => Actor<ReturnType<typeof createFeatureMachine>>
  queues: Map<string, RecordLine[]>
  decisionsRecorded: Map<string, number>
  lineNumbers: Map<RecordLine, number>
  replayedResults: Map<string, number>
  live: Set<string>
  settling: Set<string>
  chains: Map<string, Promise<void>>
  progressed: boolean
  divergence: Error | undefined
  queue: (name: string) => RecordLine[]
  takeEvent: (name: string) => void
  eventTaken: (name: string) => Promise<void>
  diverge: (error: Error) => Error
  append: (name: string, line: RecordLine) => Promise<void>
  whileSettling: (name: string, write: () => Promise<void>) => Promise<void>
}

export function recordReplay(
  records: Records | undefined,
  run: Pick<RecordReplay, 'feature' | 'pipeline' | 'observing' | 'actor'> & { append: AppendRecord },
): RecordReplay {
  const { feature } = run
  const ownerOf = (name: string) => (name === FEATURE ? { feature } : { feature, ticket: TicketId.parse(name) })

  // The lines each record has left to replay. A decision is replayed by the machine itself, so it is not
  // queued: only its count is kept, so that it is not recorded twice.
  const queues = new Map<string, RecordLine[]>()
  const decisionsRecorded = new Map<string, number>()
  const lineNumbers = new Map<RecordLine, number>()
  for (const [name, lines] of Object.entries({ ...records?.tickets, [FEATURE]: records?.feature ?? [] })) {
    for (const [index, line] of lines.entries()) {
      lineNumbers.set(line, index + 1)
    }
    queues.set(
      name,
      lines.filter((line) => line.kind !== 'start' && line.kind !== 'decision'),
    )
    decisionsRecorded.set(name, lines.filter((line) => line.kind === 'decision').length)
  }

  const waiting = new Map<string, (() => void)[]>()

  const replay: RecordReplay = {
    ...run,
    queues,
    decisionsRecorded,
    lineNumbers,
    replayedResults: new Map<string, number>(),
    // A record is live once its replay is over: its steps run on the runner, and humans may send it events.
    live: new Set<string>(),
    settling: new Set<string>(),
    // One record's lines are committed one at a time, in order.
    chains: new Map<string, Promise<void>>(),
    // Until a live step ends or a human sends an event, every step the machines ask for follows from the records
    // alone: the stopped run had started it.
    progressed: records === undefined,
    divergence: undefined,
    queue: (name) => queues.get(name) ?? [],
    takeEvent: (name) => {
      replay.queue(name).shift()
      const waiters = waiting.get(name) ?? []
      waiting.delete(name)
      for (const resume of waiters) {
        resume()
      }
    },
    eventTaken: (name) =>
      new Promise((resolve) => {
        waiting.set(name, [...(waiting.get(name) ?? []), resolve])
      }),
    diverge: (error) => {
      replay.divergence ??= error
      queueMicrotask(() => replay.actor().stop())
      return error
    },
    append: (name, line) => {
      const next = (replay.chains.get(name) ?? Promise.resolve()).then(async () => {
        // Warning: a line written after a lost one leaves a record no resume can replay: the run stops, and writes no more.
        if (replay.divergence !== undefined) {
          return
        }
        try {
          await run.append(ownerOf(name), line)
        } catch (error) {
          replay.diverge(new Error(`a ${line.kind} line of ${name}'s record was not written: ${messageOf(error)}`))
        }
      })
      replay.chains.set(name, next)
      return next
    },
    whileSettling: async (name, write) => {
      replay.settling.add(name)
      try {
        await write()
      } finally {
        replay.settling.delete(name)
      }
    },
  }
  return replay
}

export const nameOf = (ticket: TicketId | undefined) => ticket ?? FEATURE

export const attemptKey = (name: string, { step, attempt }: { step: string; attempt: number }) =>
  `${name} ${step} #${attempt}`
