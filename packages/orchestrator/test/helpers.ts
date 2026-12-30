import { ActorId } from '@bernard/contracts/actor-id'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { DecisionId, type TicketId } from '@bernard/contracts/ids'
import type { Pipeline } from '@bernard/contracts/pipeline/pipeline'
import type { fakeRecords } from '@bernard/testing/doubles'
import { id } from '@bernard/testing/ids'
import { reached } from '@bernard/testing/run'
import { createActor, waitFor } from 'xstate'
import { createFeatureMachine } from '#orchestrator/feature/feature.ts'
import { FeatureRun } from '#orchestrator/feature/feature-run.ts'
import type { StepRunner, TrackLive } from '#orchestrator/ports.ts'
import { resumeFeature, startFeature } from '#orchestrator/record/record.ts'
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
    input: { actorId: new ActorId(id.FEATURE), naming: DEFAULT_BRANCH_NAMING, pipeline },
  }).start()
}
export const start = (pipeline: Pipeline, runner: StepRunner) => startWith(pipeline, { runner })

export type FeatureActor = ReturnType<typeof start>
export const at = (run: FeatureActor | FeatureRun, path: string) =>
  run instanceof FeatureRun ? reached(run, (s) => isAt(s, path)) : waitFor(run, (s) => isAt(s, path))
/** Waits on the ticket's own actor: a child's transitions don't emit a new parent snapshot. */
export async function ticketAt(
  run: FeatureActor | FeatureRun,
  { ticket, path }: { ticket: TicketId; path: string },
): Promise<{ context: TicketContext }> {
  if (run instanceof FeatureRun) {
    return recordedTicketAt(run, { ticket, path })
  }
  const { machineId } = ActorId.of(id.FEATURE, ticket)
  const parent = await waitFor(run, (s) => machineId in s.children, { timeout: 2000 })
  const child = parent.children[machineId]
  if (!child) {
    throw new Error(`ticket ${ticket} has no actor`)
  }
  const snapshot = await waitFor(child, (s) => 'context' in s && isAt(s, `${s.context.graph}.${path}`), {
    timeout: 2000,
  })
  if (!('context' in snapshot)) {
    throw new Error(`ticket ${ticket} is not run by a machine`)
  }
  return snapshot
}
async function recordedTicketAt(run: FeatureRun, { ticket, path }: { ticket: TicketId; path: string }) {
  await reached(run, () => {
    const snapshot = ticketOf(run, ticket)
    return snapshot !== undefined && isAt(snapshot, `${snapshot.context.graph}.${path}`)
  })
  const snapshot = ticketOf(run, ticket)
  if (snapshot === undefined) {
    throw new Error(`ticket ${ticket} is not run by a machine`)
  }
  return snapshot
}

export function ticketOf(run: FeatureRun, ticket: TicketId) {
  const snapshot = run.actorOf(ActorId.forTicket(id.FEATURE, ticket)).snapshot
  return snapshot !== undefined && isTicket(snapshot) ? snapshot : undefined
}

function isTicket(snapshot: object): snapshot is { value: unknown; context: TicketContext } {
  return 'context' in snapshot
}

export const historyOf = (snapshot: { context: StepContext }, step: string) =>
  snapshot.context.history.filter((attempt) => attempt.step === step)

export const answersOf = (answers: Record<string, string>) =>
  new Map(Object.entries(answers).map(([id, text]) => [DecisionId.parse(id), text]))

/** Waits until the condition holds, polling: a record is not an actor. */
export async function until(condition: () => boolean) {
  for (let tries = 0; !condition(); tries++) {
    if (tries > 500) {
      throw new Error('the condition never held')
    }
    await new Promise((resolve) => setTimeout(resolve, 2))
  }
}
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
  run.start()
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
  run.start()
  return run
}
