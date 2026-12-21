import { type FeatureName, TicketId } from '@bernard/contracts/ids'
import type { History } from '@bernard/orchestrator/history/history'
import { type RecordLine, type RecordOwner, recordLog, settledOutcome } from '@bernard/orchestrator/record/layout'
import { latest, MAX_EXCERPT, type Occurrence, type RecordSample } from './causes.ts'
import { type FailedAttempt, failedAttempt, failureOccurrence } from './failed-attempt.ts'

export function ownerOf(feature: FeatureName, ticket: TicketId | undefined): RecordOwner {
  return { feature, ...(ticket !== undefined && { ticket }) }
}

export function recordOccurrences(
  feature: FeatureName,
  {
    featuresFolder,
    records,
    exhausted,
    reviewSteps,
  }: {
    featuresFolder: string
    records: Pick<History, 'feature' | 'tickets'>
    exhausted: Record<TicketId, string[]>
    reviewSteps: Set<string>
  },
): { occurrences: Occurrence[]; failed: FailedAttempt[] } {
  const occurrences: Occurrence[] = []
  const failed: FailedAttempt[] = []
  const into = { occurrences, failed, reviewSteps }
  addRecord(into, {
    log: recordLog(featuresFolder, ownerOf(feature, undefined)),
    owner: ownerOf(feature, undefined),
    lines: records.feature,
    firstLine: 2,
  })
  for (const [id, lines] of Object.entries(records.tickets)) {
    const owner = ownerOf(feature, TicketId.parse(id))
    addRecord(into, { log: recordLog(featuresFolder, owner), owner, lines, firstLine: 1 })
  }
  for (const step of new Set(Object.values(exhausted).flat())) {
    const at = Object.entries(exhausted)
      .filter(([, steps]) => steps.some((id) => id === step))
      .map(
        ([ticket]) =>
          records.tickets[TicketId.parse(ticket)]?.findLast((line) => 'step' in line && line.step === step)?.at,
      )
      .reduce(latest, undefined)
    occurrences.push({ kind: 'exhausted', step, feature, ...(at !== undefined && { at }) })
  }
  return { occurrences, failed }
}

function addRecord(
  {
    occurrences,
    failed,
    reviewSteps,
  }: { occurrences: Occurrence[]; failed: FailedAttempt[]; reviewSteps: Set<string> },
  { log, owner, lines, firstLine }: { log: string; owner: RecordOwner; lines: RecordLine[]; firstLine: number },
): void {
  const { feature } = owner
  for (const [index, line] of lines.entries()) {
    const at = line.at === undefined ? {} : { at: line.at }
    const sample = (text: string, attempt?: number): RecordSample => ({
      ...owner,
      ...(attempt !== undefined && { attempt }),
      record: `${log}:${index + firstLine}`,
      excerpt: text.slice(0, MAX_EXCERPT),
    })
    const settled = settledOutcome(line)
    if (line.kind === 'crash') {
      occurrences.push({ kind: 'crash', step: line.step, feature, ...at, sample: sample(line.error, line.attempt) })
    } else if (settled !== undefined) {
      addFailure({ occurrences, failed, reviewSteps }, failedAttempt({ settled, owner, ...at, sample }))
    } else if (line.kind === 'event' && line.event.type === 'gate.changesRequested') {
      occurrences.push({
        kind: 'changes-requested',
        step: line.event.step ?? '',
        feature,
        ...at,
        sample: sample(line.event.feedback),
      })
    }
  }
}

function addFailure(
  {
    occurrences,
    failed,
    reviewSteps,
  }: { occurrences: Occurrence[]; failed: FailedAttempt[]; reviewSteps: Set<string> },
  failure: FailedAttempt | undefined,
): void {
  if (failure === undefined) {
    return
  }
  if (reviewSteps.has(failure.step)) {
    failed.push(failure)
  } else {
    occurrences.push(failureOccurrence(failure))
  }
}
