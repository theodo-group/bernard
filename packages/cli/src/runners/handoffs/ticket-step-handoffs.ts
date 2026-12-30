import type { FeatureName, TicketId } from '@bernard/contracts/ids'
import { attemptDir, parsePast, parseProgress } from '@bernard/orchestrator/record/layout'
import { ticketsOf } from '@bernard/orchestrator/record/records'
import { isCommandRequest, type StepRequest } from '@bernard/orchestrator/step/step'
import type { RecordReads } from '#cli/records/port.ts'
import type { Runner } from '#cli/runners/runner.ts'

type Reads = Pick<RecordReads, 'read' | 'readAttempt'>

const describesFeature = (request: StepRequest) =>
  request.ticket === undefined && !isCommandRequest(request) && request.handoff === 'describe'

async function attemptsOf(records: Reads, owner: { feature: FeatureName; ticket: TicketId }) {
  const lines = parseProgress((await records.read(owner)) ?? '', owner)
  const fresh = lines.findLastIndex((line) => line.kind === 'event' && line.event.type === 'fresh')
  return lines
    .slice(fresh + 1)
    .flatMap((line) => (line.kind === 'result' ? [{ step: line.step, attempt: line.attempt }] : []))
}

async function handoffsOf(records: Reads, { features, feature }: { features: string; feature: FeatureName }) {
  const record = await records.read({ feature })
  const tickets = record === undefined ? [] : ticketsOf(parsePast(record, { feature }).lines)
  const files = await Promise.all(
    tickets.map(async (ticket) => {
      const owner = { feature, ticket }
      const attempts = await attemptsOf(records, owner)
      return Promise.all(
        attempts.map(async (at) => ({
          path: `${attemptDir(features, { owner, ...at })}/handoff.json`,
          content: await records.readAttempt(owner, at),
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
      const files = await handoffsOf(records, { features, feature: request.feature })
      for (const file of files.filter(({ content }) => content !== '')) {
        await runner.placeFile(request, file)
      }
      return runner.run({ ...request, ticketStepHandoffs: files.map(({ path }) => path) }, options)
    },
  }
}
