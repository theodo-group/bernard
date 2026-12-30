import { FeatureName } from '@bernard/contracts/ids'
import { id } from '@bernard/testing/ids'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it } from 'vitest'
import { jsonlTelemetry } from '#telemetry/jsonl.ts'
import { workspaceQueueOf } from './workspace-queue.ts'

const at = '2026-11-30T10:00:00.000Z'
const running = { state: 'running', step: 'implement', attempt: 1, crashes: 0 }
const queued = (place: number) => ({ state: 'queued', step: 'implement', attempt: 1, crashes: 0, place })
const stateLine = (actor: string, view: unknown) =>
  JSON.stringify({ at, type: 'state', actor, paths: 'implement.running', view })

type Run = { feature: FeatureName; pid: number; startedAt?: string; lines: string[] }

function telemetryWith(runs: Run[]) {
  const telemetry = jsonlTelemetry(tempFolder('bernard-queue-'))
  for (const { feature, pid, startedAt = at, lines } of runs) {
    const writer = telemetry.start({ command: 'run', feature, pid, startedAt })
    for (const line of lines) {
      writer.append({ kind: 'trace' }, line)
    }
  }
  return telemetry
}

function run(lines: string[], extra: Partial<Run> = {}): Run {
  return { feature: id.FEATURE, pid: 17, lines, ...extra }
}

describe('the queue for a workspace slot the run of a process shows', () => {
  it('gives each actor whose last state is queued its place, and none to one that left the queue', async () => {
    const telemetry = telemetryWith([
      run([
        stateLine('ticket-01', queued(1)),
        stateLine('ticket-02', queued(2)),
        stateLine('ticket-01', running),
        stateLine('ticket-02', queued(1)),
        stateLine('feature', queued(3)),
      ]),
    ])

    expect(await workspaceQueueOf(telemetry, { feature: id.FEATURE, pid: 17 })).toEqual(
      new Map([
        ['ticket-02', 1],
        ['feature', 3],
      ]),
    )
  })

  it('reads no queue from the run of another feature', async () => {
    const telemetry = telemetryWith([
      run([stateLine('ticket-01', queued(1))], { feature: FeatureName.parse('payroll') }),
    ])

    expect(await workspaceQueueOf(telemetry, { feature: id.FEATURE, pid: 17 })).toEqual(new Map())
  })

  it('reads no queue from the run of another process, though it is the latest of the feature', async () => {
    const telemetry = telemetryWith([
      run([stateLine('ticket-01', running)], { pid: 17, startedAt: '2026-11-30T09:00:00.000Z' }),
      run([stateLine('ticket-01', queued(1))], { pid: 99, startedAt: at }),
    ])

    expect(await workspaceQueueOf(telemetry, { feature: id.FEATURE, pid: 17 })).toEqual(new Map())
  })

  it('reads the run of the process, not an older run of the feature that stopped queued', async () => {
    const telemetry = telemetryWith([
      run([stateLine('ticket-02', queued(1))], { pid: 12, startedAt: '2026-11-30T09:00:00.000Z' }),
      run([stateLine('ticket-02', running)], { pid: 17, startedAt: at }),
    ])

    expect(await workspaceQueueOf(telemetry, { feature: id.FEATURE, pid: 17 })).toEqual(new Map())
  })

  it('reads no queue from a run that wrote no trace yet', async () => {
    expect(await workspaceQueueOf(telemetryWith([run([])]), { feature: id.FEATURE, pid: 17 })).toEqual(new Map())
  })

  it('reads a trace written before workspaces queued, and a line it cannot parse, as no queue', async () => {
    const telemetry = telemetryWith([
      run([stateLine('ticket-01', running), 'not json', stateLine('ticket-02', { state: 'paused' })]),
    ])

    expect(await workspaceQueueOf(telemetry, { feature: id.FEATURE, pid: 17 })).toEqual(new Map())
  })
})
