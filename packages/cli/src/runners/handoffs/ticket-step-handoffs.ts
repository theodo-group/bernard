import { ActorId } from '@bernard/contracts/actor-id'
import { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import { attemptDir, parsePast, parseProgress } from '@bernard/orchestrator/record/layout'
import { ticketsOf } from '@bernard/orchestrator/record/records'
import { isCommandRequest, type StepRequest } from '@bernard/orchestrator/step/step'
import type { RecordReads } from '#cli/records/port.ts'
import { workingCopyOf } from '#cli/runners/git/working-copy-ref.ts'
import type { Runner } from '#cli/runners/runner.ts'

type Reads = Pick<RecordReads, 'read' | 'readAttempt'>

const describesFeature = (request: StepRequest) =>
  request.ref.actorId.ticket === undefined && !isCommandRequest(request) && request.handoff === 'describe'

async function attemptsOf(records: Reads, actorId: ActorId) {
  const lines = parseProgress((await records.read(actorId)) ?? '', actorId)
  const fresh = lines.findLastIndex((line) => line.kind === 'event' && line.event.type === 'fresh')
  return lines.slice(fresh + 1).flatMap((line) => (line.kind === 'result' ? [new AttemptRef(actorId, line)] : []))
}

async function handoffsOf(records: Reads, { features, actorId }: { features: string; actorId: ActorId }) {
  const record = await records.read(actorId)
  const tickets = record === undefined ? [] : ticketsOf(parsePast(record, actorId).lines)
  const files = await Promise.all(
    tickets.map(async (ticket) => {
      const attempts = await attemptsOf(records, ActorId.forTicket(actorId.feature, ticket))
      return Promise.all(
        attempts.map(async (ref) => ({
          path: `${attemptDir(features, ref)}/handoff.json`,
          content: await records.readAttempt(ref),
        })),
      )
    }),
  )
  return files.flat()
}

export function withTicketStepHandoffs(
  runner: Runner,
  { features, records }: { features: string; records: Reads },
): Runner {
  return {
    ...runner,
    // Warning: `rejoin` passes untouched: the files were placed before the session started, and a read that fails here would leave that session running.
    run: async (request, options) => {
      if (!describesFeature(request)) {
        return runner.run(request, options)
      }
      const files = await handoffsOf(records, { features, actorId: request.ref.actorId })
      for (const file of files.filter(({ content }) => content !== '')) {
        await runner.placeFile(workingCopyOf(request), file)
      }
      return runner.run({ ...request, ticketStepHandoffs: files.map(({ path }) => path) }, options)
    },
  }
}
