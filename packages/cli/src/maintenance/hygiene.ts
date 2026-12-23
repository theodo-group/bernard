import { ActorId } from '@bernard/contracts/actor-id'
import { AttemptRef } from '@bernard/contracts/attempt-ref'
import { HygieneHandoffSchema } from '@bernard/contracts/handoffs/hygiene'
import { type FeatureName, StepId } from '@bernard/contracts/ids'
import { parseJson } from '@bernard/contracts/json'
import { HYGIENE_STEPS } from '@bernard/contracts/pipeline/core-pipelines'
import type { ReadLine } from '@bernard/orchestrator/record/layout'
import { lastPassedAttempt } from '@bernard/orchestrator/record/records'
import { z } from 'zod'
import type { RecordReads } from '#cli/records/port.ts'
import { type ChangedFile, FilesToReadSchema, matchesAny } from './changed-files.ts'

const ScopeHandoffSchema = z.object({ files: FilesToReadSchema })

/** Whether each hygiene step of the scan passed. */
export const readHygiene = (lines: ReadLine[]): boolean =>
  HYGIENE_STEPS.every((step) => lastPassedAttempt(lines, step) !== undefined)

/** The files the scan of `feature` had to read and did not. */
export async function leftUnread(
  { feature, lines }: { feature: FeatureName; lines: ReadLine[] },
  records: Pick<RecordReads, 'readAttempt'>,
): Promise<ChangedFile[]> {
  const handoffOf = async <Schema extends z.ZodType>(name: string, schema: Schema) => {
    const step = StepId.parse(name)
    const attempt = lastPassedAttempt(lines, step)?.attempt ?? 1
    const ref = new AttemptRef(new ActorId(feature), { step, attempt })
    const text = await records.readAttempt(ref)
    return parseJson(schema, { text, file: `the handoff of ${ref.label} of ${feature}` })
  }
  const { files } = await handoffOf('scope', ScopeHandoffSchema)
  const [app, tests] = await Promise.all([
    handoffOf('app-hygiene', HygieneHandoffSchema),
    handoffOf('test-hygiene', HygieneHandoffSchema),
  ])
  return [...unreadOf(files.app, app), ...unreadOf(files.tests, tests)]
}

const unreadOf = (files: ChangedFile[], { read, skipped }: z.infer<typeof HygieneHandoffSchema>): ChangedFile[] =>
  files.filter(({ path }) => !read.includes(path) && !matchesAny(path, skipped))
