import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { DecisionId, type TicketId } from '@bernard/contracts/ids'
import type { Pipeline } from '@bernard/contracts/pipeline/pipeline'
import type { fakeRecords } from '@bernard/testing/doubles'
import { id } from '@bernard/testing/ids'
import { waiting } from '@bernard/testing/waits'
import { createActor, waitFor } from 'xstate'
import { createFeatureMachine, ticketActorId } from '#orchestrator/feature/feature.ts'
import type { StepRunner, TrackLive } from '#orchestrator/ports.ts'
import { type FeatureRun, resumeFeature, startFeature } from '#orchestrator/record/record.ts'
import { isAt } from '#orchestrator/status/status.ts'
import type { StepContext, StepRequest } from '#orchestrator/step/step.ts'
import type { TicketContext } from '#orchestrator/ticket/ticket.ts'

export const TWO_TICKETS = {
  tickets: [
    {
      tickets: [
        { id: id.FIRST_TICKET, dependsOn: [] },
        { id: id.SECOND_TICKET, dependsOn: [id.FIRST_TICKET] },
      ],
    },
  ],
}

export const tickets = (...given: [TicketId, TicketId[]][]) => ({
  tickets: [{ tickets: given.map(([id, dependsOn]) => ({ id, dependsOn })) }],
})
export const oneTicket = tickets([id.FIRST_TICKET, []])

export function startWith(pipeline: Pipeline, options: NonNullable<Parameters<typeof createFeatureMachine>[1]>) {
  return createActor(createFeatureMachine(pipeline, options), {
    input: { feature: id.FEATURE, naming: DEFAULT_BRANCH_NAMING, pipeline },
  }).start()
}
export const start = (pipeline: Pipeline, runner: StepRunner) => startWith(pipeline, { runner })

export type FeatureActor = ReturnType<typeof start>
type Actor = FeatureActor | FeatureRun['actor']

export const at = (actor: Actor, path: string) =>
  waiting(
    () => `the feature at ${path}, which is at ${JSON.stringify(actor.getSnapshot().value)}`,
    (signal) => waitFor(actor, (s) => isAt(s, path), { signal }),
  )
/** Waits on the ticket's own actor: a child's transitions don't emit a new parent snapshot. */
export async function ticketAt(
  actor: Actor,
  { ticket, path }: { ticket: TicketId; path: string },
): Promise<{ context: TicketContext }> {
  const parent = await waiting(
    () => `the ticket ${ticket} to start, while the feature is at ${JSON.stringify(actor.getSnapshot().value)}`,
    (signal) => waitFor(actor, (s) => ticketActorId(ticket) in s.children, { signal }),
  )
  const child = parent.children[ticketActorId(ticket)]
  if (!child) {
    throw new Error(`ticket ${ticket} has no actor`)
  }
  const snapshot = await waiting(
    () => {
      const now = child.getSnapshot()
      return `the ticket ${ticket} at ${path}, which is at ${'value' in now ? JSON.stringify(now.value) : now.status}`
    },
    (signal) => waitFor(child, (s) => 'context' in s && isAt(s, `${s.context.graph}.${path}`), { signal }),
  )
  if (!('context' in snapshot)) {
    throw new Error(`ticket ${ticket} is not run by a machine`)
  }
  return snapshot
}
export const historyOf = (snapshot: { context: StepContext }, step: string) =>
  snapshot.context.history.filter((attempt) => attempt.step === step)

export const answersOf = (answers: Record<string, string>) =>
  new Map(Object.entries(answers).map(([id, text]) => [DecisionId.parse(id), text]))

export const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

export async function startRecorded(
  pipeline: Pipeline,
  { runner, records, track }: { runner: StepRunner; records: ReturnType<typeof fakeRecords>; track?: TrackLive },
) {
  const run = await startFeature({
    feature: id.FEATURE,
    naming: DEFAULT_BRANCH_NAMING,
    name: 'bugfix',
    pipeline,
    runner,
    append: records.append,
    ...(track && { track }),
  })
  run.actor.start()
  return run
}
export function resumed(
  runner: StepRunner,
  {
    records,
    recorded = records.records(),
    onCrash,
    track,
  }: {
    records: ReturnType<typeof fakeRecords>
    recorded?: Parameters<typeof resumeFeature>[0]['records']
    onCrash?: (request: StepRequest, error: Error) => void
    track?: TrackLive
  },
) {
  const run = resumeFeature({
    feature: id.FEATURE,
    naming: DEFAULT_BRANCH_NAMING,
    records: recorded,
    runner,
    append: records.append,
    ...(onCrash && { onCrash }),
    ...(track && { track }),
  })
  run.actor.start()
  return run
}
