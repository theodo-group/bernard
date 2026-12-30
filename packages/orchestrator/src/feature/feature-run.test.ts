import { ActorId } from '@bernard/contracts/actor-id'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { StepId } from '@bernard/contracts/ids'
import { aLinearUpstream, aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { anAttemptRef, anOutcome, aStepRequest } from '@bernard/testing/step'
import { idle } from '@bernard/testing/waits'
import { describe, expect, it } from 'vitest'
import { type AppendRecord, idleRunner } from '#orchestrator/ports.ts'
import type { RecordLine } from '#orchestrator/record/layout.ts'
import { FeatureRun } from './feature-run.ts'

const start = { name: 'bugfix', pipeline: aPipeline({ upstream: aLinearUpstream('plan') }) }
const plan = StepId.parse('plan')
const planned: RecordLine = { kind: 'result', step: plan, attempt: 1, outcome: anOutcome() }

const runOf = ({
  lines,
  observing = false,
  append = async () => {},
}: {
  lines: RecordLine[]
  observing?: boolean
  append?: AppendRecord
}) =>
  new FeatureRun(
    { feature: id.FEATURE, naming: DEFAULT_BRANCH_NAMING, runner: idleRunner, append },
    { start, observing, records: { feature: [{ kind: 'start', ...start }, ...lines], tickets: {} } },
  )

describe('a run ready for a human event', () => {
  it('is one whose records are all replayed', async () => {
    const run = runOf({ lines: [planned], observing: true })
    expect(run.isReady).toBe(false)
    run.start()
    await run.replayed()
    expect(run.isReady).toBe(true)
    run.stop()
  })

  it('is not one that is writing the result of a step', async () => {
    let release = () => {}
    const run = runOf({
      lines: [],
      append: () =>
        new Promise<void>((resolve) => {
          release = resolve
        }),
    })
    const actorId = ActorId.forTicket(id.FEATURE, id.FIRST_TICKET)
    const live = async () => ({ outcome: anOutcome() })
    const ran = run.actorOf(actorId).run(aStepRequest({ ref: anAttemptRef({ actorId }) }), { live, rejoin: live })
    await idle()
    expect(run.isReady).toBe(false)
    release()
    await ran
    expect(run.isReady).toBe(true)
  })
})
