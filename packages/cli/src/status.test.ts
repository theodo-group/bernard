import type { FeatureName } from '@bernard/contracts/ids'
import { readHistory } from '@bernard/orchestrator/history/history'
import type { FeatureView } from '@bernard/orchestrator/status/feature-view'
import { aFeature } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { aRunningTicket } from '@bernard/testing/ticket'
import { describe, expect, it } from 'vitest'
import { type FeatureStatus, featureDetail, featureLines, pastFeature, pastLines, withRunSessions } from './status.ts'

const at = new Date('2026-11-30T10:00:00.000Z')
const remote = { pid: 4242, since: '2026-11-30T09:00:00.000Z' }
const local = { pid: 17, since: '2026-11-30T08:00:00.000Z' }

const status = (view: FeatureView, driver?: FeatureStatus['driver']): FeatureStatus => ({
  view,
  lastActivity: at,
  driver,
})

const retried: FeatureView = aFeature({
  tickets: [
    {
      ticket: id.SECOND_TICKET,
      state: 'running',
      step: id.defaultStep('apply-review'),
      attempt: 5,
      crashes: 0,
      startedOn: 'retry',
    },
  ],
})

describe('a feature driven from its run session on another host', () => {
  it('shows its step in progress, driven by the process of its run session', async () => {
    const shown = await withRunSessions([status(retried)], async () => remote)

    expect(featureLines(shown)[0]).toMatch(/ {2}running, process 4242$/)
    expect(shown.flatMap((one) => featureDetail(one, []))).toContain('  ticket 02: apply-review #5 in progress')
  })

  it('stays left by a stopped run when no run session of it is live', async () => {
    const shown = await withRunSessions([status(retried)], async () => undefined)

    expect(shown.flatMap((one) => featureDetail(one, []))).toContain(
      '  ticket 02: apply-review #5 left by a stopped run after its retry, no result recorded',
    )
  })

  it('asks the run session only of a feature with a running step that no process here drives', async () => {
    const asked: FeatureName[] = []
    const idle = aFeature({ feature: id.FEATURE })
    const drivenHere = aFeature({ tickets: [aRunningTicket()] })

    const shown = await withRunSessions([status(idle), status(drivenHere, local), status(retried)], async (feature) => {
      asked.push(feature)
      return remote
    })

    expect(asked).toEqual([retried.feature])
    expect(shown.map(({ driver }) => driver)).toEqual([undefined, local, remote])
  })
})

describe('a feature whose upstream ended it with no ticket', () => {
  it('reads DONE', () => {
    const ended = aFeature({ upstream: { state: 'done' }, tickets: [] })

    expect(featureLines([status(ended)])[0]).toMatch(/^\S+ {2}DONE /)
  })

  it('reads DONE when recorded on a pipeline this version cannot resume', async () => {
    const upstream = { start: 'audit', steps: { audit: { onPass: 'report' }, report: { onPass: 'DONE' } } }
    const lines = [
      { kind: 'start', name: 'audit', pipeline: { upstream } },
      ...['audit', 'report'].map((step) => ({
        kind: 'result',
        step,
        attempt: 1,
        outcome: { result: 'passed', decisions: [] },
      })),
    ]
    const history = await readHistory(id.FEATURE, async (actorId) =>
      actorId.ticket === undefined ? lines.map((line) => JSON.stringify(line)).join('\n') : undefined,
    )
    if (history === undefined) {
      throw new Error('the feature has a record')
    }

    expect(pastLines([pastFeature(id.FEATURE, history)])[0]).toMatch(/^\S+ {2}DONE {2}/)
  })
})
