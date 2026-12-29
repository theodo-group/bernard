import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import type { Waiting } from '@bernard/contracts/record/snapshot'
import { stampLine } from '@bernard/telemetry/log-stamp'
import type { RunWriter, Telemetry } from '@bernard/telemetry/telemetry'

export const PREPARING = { feature: 'payroll-export', pid: 2, startedAt: '2026-11-04T10:00:00.000Z' }

export async function startLiveRun(
  telemetry: Telemetry,
  {
    pipelineFrom,
    waits = {},
    events = [],
  }: { pipelineFrom?: string; waits?: Record<string, Waiting>; events?: object[] },
): Promise<string> {
  const writer = telemetry.start({ ...PREPARING, feature: FeatureName.parse(PREPARING.feature), command: 'run' })
  const event = { at: PREPARING.startedAt, type: 'environment', where: '262-plan', action: 'wait', waited: 1.5 }
  writer.append({ kind: 'trace' }, JSON.stringify(event))
  if (pipelineFrom !== undefined) {
    const lines = (await telemetry.read(pipelineFrom, { kind: 'trace' })) ?? []
    const pipeline = lines.find((line) => line.includes('"run.pipeline"'))
    if (pipeline === undefined) {
      throw new Error(`run ${pipelineFrom} has no pipeline line in the fixture`)
    }
    writer.append({ kind: 'trace' }, pipeline)
    writePassedImplements(writer)
    writeLiveAttempt(writer)
  }
  for (const event of events) {
    writer.append({ kind: 'trace' }, JSON.stringify(event))
  }
  for (const [actor, waiting] of Object.entries(waits)) {
    writer.snapshot(actor, { status: 'active', value: waiting.step, context: {}, waiting })
  }
  return writer.run
}

const PAST_IMPLEMENTS = 5
const PAST_DURATION_MS = 5 * 60_000
const LIVE_SINCE_MS = 25 * 60_000

const stepEvent = (type: 'step.start' | 'step.end', { ticket, at }: { ticket: string; at: string }) => ({
  at,
  type,
  where: `ticket-${ticket}`,
  ...(type === 'step.start' ? { attemptId: `ticket-${ticket}/implement-1`, supervisor: 'none' } : {}),
  step: 'implement',
  ticket,
  attempt: 1,
  request: {
    feature: PREPARING.feature,
    branch: `ticket/${PREPARING.feature}-${ticket}`,
    baseBranch: `feat/${PREPARING.feature}`,
    ticket,
    step: 'implement',
    attempt: 1,
    prompt: { params: {} },
    subagents: [],
    handoff: 'implement',
  },
})

function writePassedImplements(writer: RunWriter) {
  const start = Date.parse(PREPARING.startedAt)
  for (let n = 1; n <= PAST_IMPLEMENTS; n += 1) {
    const ticket = String(n).padStart(2, '0')
    const at = start + n * 60_000
    writer.append(
      { kind: 'trace' },
      JSON.stringify(stepEvent('step.start', { ticket, at: new Date(at).toISOString() })),
    )
    writer.append(
      { kind: 'trace' },
      JSON.stringify({
        ...stepEvent('step.end', { ticket, at: new Date(at + PAST_DURATION_MS).toISOString() }),
        outcome: { result: 'passed', decisions: [] },
        usage: { durationMs: PAST_DURATION_MS },
      }),
    )
  }
}

function writeLiveAttempt(writer: RunWriter) {
  const ticket = String(PAST_IMPLEMENTS + 1).padStart(2, '0')
  const startedAt = new Date(Date.now() - LIVE_SINCE_MS)
  writer.append({ kind: 'trace' }, JSON.stringify(stepEvent('step.start', { ticket, at: startedAt.toISOString() })))
  const lines = [
    'I read the plan before touching the payroll model.',
    '→ Read#r0 src/payroll/export.ts',
    '←#r0 (80 lines)',
    '→ Bash#b1 pnpm test',
  ]
  const folder = join(writer.location, 'attempts', `ticket-${ticket}`)
  mkdirSync(folder, { recursive: true })
  const stamped = lines.map((line, minute) => stampLine(line, new Date(startedAt.getTime() + (minute + 1) * 60_000)))
  writeFileSync(join(folder, 'implement-1.log'), `${stamped.join('\n')}\n`)
}
