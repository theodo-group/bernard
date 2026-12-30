import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ActorId } from '@bernard/contracts/actor-id'
import { type FeatureName, StepId, TicketId } from '@bernard/contracts/ids'
import { parseJson } from '@bernard/contracts/json'
import { HYGIENE_STEPS, NOTHING_TO_FIX } from '@bernard/contracts/pipeline/core-pipelines'
import { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import { parseProgress, type ReadLine, settledOutcome } from '@bernard/orchestrator/record/layout'
import { lastPassedAttempt } from '@bernard/orchestrator/record/records'
import { z } from 'zod'
import type { RecordReads } from '#cli/records/port.ts'
import type { FilesToRead } from './changed-files.ts'

export const BATCH_LINES = 50_000

const HygieneTicketSchema = z.object({
  id: TicketId,
  title: z.string(),
  graph: z.enum(['app-hygiene', 'test-hygiene']),
  files: z.array(z.string()),
})

export type HygieneTicket = z.infer<typeof HygieneTicketSchema>

const ScopeHandoffSchema = z.object({ hygiene: z.array(HygieneTicketSchema) })

export function hygieneTickets({ app, tests }: FilesToRead, lines: Map<string, number>): HygieneTicket[] {
  return [
    ...batchesOf(app, lines).map((files) => ({ graph: 'app-hygiene' as const, title: 'Improve the app code', files })),
    ...batchesOf(tests, lines).map((files) => ({ graph: 'test-hygiene' as const, title: 'Improve the tests', files })),
  ].map((ticket, index) => ({ id: TicketId.parse(String(index + 1).padStart(2, '0')), ...ticket }))
}

function batchesOf(files: string[], lines: Map<string, number>): string[][] {
  const batches: string[][] = []
  let size = 0
  for (const file of files) {
    const count = lines.get(file) ?? 0
    const batch = batches.at(-1)
    if (batch === undefined || size + count > BATCH_LINES) {
      batches.push([file])
      size = count
    } else {
      batch.push(file)
      size += count
    }
  }
  return batches
}

export function writeHygieneTickets(folder: string, tickets: HygieneTicket[]): void {
  mkdirSync(folder, { recursive: true })
  for (const { id, title, graph, files } of tickets) {
    writeFileSync(
      join(folder, `${id}-${graph}.md`),
      `# ${title}\n\n## Scope\n\n${files.map((file) => `- \`${file}\``).join('\n')}\n\n## Acceptance criteria\n\n1. Every file of the scope is read whole, and what is worth a change in it is fixed.\n2. No other existing file changes.\n`,
    )
  }
}

/** The files of the last scan's hygiene tickets that no session read to the end. */
export async function leftUnread(
  { feature, lines }: { feature: FeatureName; lines: ReadLine[] },
  records: Pick<RecordReads, 'read' | 'readAttempt'>,
): Promise<string[]> {
  const attempt = lastPassedAttempt(lines, 'scope')?.attempt ?? 1
  const ref = new AttemptRef(new ActorId(feature), { step: StepId.parse('scope'), attempt })
  const text = await records.readAttempt(ref)
  const { hygiene } = parseJson(ScopeHandoffSchema, { text, file: `the handoff of ${ref.label} of ${feature}` })
  const left = await Promise.all(
    hygiene.map(async ({ id, graph, files }) => {
      const actorId = ActorId.forTicket(feature, id)
      const log = parseProgress((await records.read(actorId)) ?? '', actorId)
      return log.some((line) => hasRead(line, HYGIENE_STEPS[graph])) ? [] : files
    }),
  )
  return left.flat()
}

function hasRead(line: ReadLine, step: string): boolean {
  const settled = settledOutcome(line)
  return (
    settled?.step === step && (settled.outcome.result === 'passed' || settled.outcome.failureClass === NOTHING_TO_FIX)
  )
}
