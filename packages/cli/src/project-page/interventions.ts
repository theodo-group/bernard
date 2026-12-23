import { TicketId } from '@bernard/contracts/ids'
import type { ReadLine } from '@bernard/orchestrator/record/layout'
import type { ReadRecords } from '@bernard/orchestrator/record/records'
import { INTERVENTIONS, type Intervention, type InterventionRow } from '@bernard/viewer/shared/project'

const isIntervention = (type: string): type is Intervention =>
  INTERVENTIONS.some((intervention) => intervention === type)

type RecordedEvent = Extract<ReadLine, { kind: 'event' }>['event']

const stepOf = (event: RecordedEvent) => ('step' in event && event.step !== undefined ? { step: event.step } : {})

type Undated = Omit<InterventionRow, 'at'> & { at?: string }

// A feature's block is copied into the record of each ticket it parks, and a feature's retry into the
// record of each ticket it revives: those copies are the feature's one intervention, not one per ticket.
function ofLines(lines: ReadLine[], ticket?: TicketId): Undated[] {
  let parkedByFeature = false
  return lines.flatMap((line) => {
    if (line.kind !== 'event') {
      return []
    }
    const { event } = line
    const { type } = event
    if (!isIntervention(type)) {
      return []
    }
    if (event.type === 'block' && event.byFeature === true) {
      parkedByFeature = true
      return []
    }
    if (event.type === 'retry' && parkedByFeature) {
      parkedByFeature = false
      return []
    }
    if (event.type === 'block') {
      parkedByFeature = false
    }
    return [
      {
        event: type,
        ...(ticket !== undefined && { ticket }),
        ...stepOf(event),
        ...(line.at !== undefined && { at: line.at }),
      },
    ]
  })
}

export const interventionStepsIn = (lines: ReadLine[]): (string | undefined)[] => ofLines(lines).map(({ step }) => step)

export function interventionsOf(records: ReadRecords, startedAt: string): InterventionRow[] {
  return [
    ...ofLines(records.feature),
    ...Object.entries(records.tickets).flatMap(([ticket, lines]) => ofLines(lines, TicketId.parse(ticket))),
  ].map((row) => ({ ...row, at: row.at ?? startedAt }))
}
