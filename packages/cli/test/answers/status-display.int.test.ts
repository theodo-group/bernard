import { TicketId } from '@bernard/contracts/ids'
import { type FeatureStanding, FeatureView } from '@bernard/orchestrator/status/feature-view'
import type { WaitingView } from '@bernard/orchestrator/status/standing'
import { aFeature } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { type FeatureStatus, featureDetail, featureLines } from '#cli/status.ts'

describe('the commands of a waiting ticket', () => {
  it('gives the command that answers each ticket waiting on a human', () => {
    const view = new FeatureView({
      feature: id.FEATURE,
      upstream: { state: 'done' },
      delivering: true,
      tickets: [
        { ticket: id.FIRST_TICKET, state: 'done' },
        {
          ticket: id.SECOND_TICKET,
          state: 'waiting',
          step: id.defaultStep('validate'),
          on: 'retry',
          error: 'tests red',
        },
      ],
    })
    const detail = featureDetail({ view, lastActivity: new Date(0) }, ['--cwd', 'app'])
    expect(detail.slice(2)).toEqual([
      '  the feature: upstream steps done',
      '  ticket 01: DONE',
      '  ticket 02: validate waiting for a retry: tests red',
      '    bernard resume invoices --cwd app -t 02 --retry',
    ])
  })

  it('gives the allowance of the files a ticket restored, next to its retry', () => {
    const view = new FeatureView({
      feature: id.FEATURE,
      upstream: { state: 'done' },
      tickets: [
        {
          ticket: id.FIRST_TICKET,
          state: 'waiting',
          step: id.defaultStep('implement'),
          on: 'retry',
          error: 'wrote outside its write scope',
          restored: ['.github/workflows/x.yml'],
        },
      ],
    })
    const detail = featureDetail({ view, lastActivity: new Date(0) }, ['--cwd', 'app'])
    expect(detail.slice(3)).toEqual([
      '  ticket 01: implement waiting for a retry: wrote outside its write scope',
      '    bernard resume invoices --cwd app -t 01 --retry',
      '    bernard resume invoices --cwd app -t 01 --allow .github/workflows/x.yml',
    ])
  })
})

describe('the status display', () => {
  const at = new Date('2026-10-20T10:00:00.000Z')
  const status = (view: Partial<FeatureStanding>, lastActivity = at): FeatureStatus => ({
    view: aFeature({ feature: id.FEATURE, trackerKey: undefined, ...view }),
    lastActivity,
  })
  const progress = (statuses: FeatureStatus[]) => featureLines(statuses).map((line) => line.split(/ {2,}/)[1])

  it('shows a feature’s progress as done, upstream, or its tickets done and waiting', () => {
    const waiting: WaitingView = { state: 'waiting', step: id.defaultStep('implement'), on: 'human', accepts: [] }
    expect(
      progress([
        status({ tickets: [{ ticket: id.FIRST_TICKET, state: 'done' }] }),
        status({ upstream: { state: 'running', step: id.defaultStep('spec'), attempt: 1, crashes: 0 } }),
        status({ upstream: { state: 'waiting', step: id.defaultStep('spec'), on: 'human', accepts: [] } }),
        status({
          tickets: [
            { ticket: id.FIRST_TICKET, state: 'done' },
            { ticket: id.SECOND_TICKET, ...waiting },
            { ticket: id.THIRD_TICKET, ...waiting },
          ],
        }),
      ]),
    ).toEqual(['DONE', 'upstream, in progress', 'upstream, 1 waiting, in progress', '1/3 done, 2 waiting, in progress'])
  })

  it('shows an unknown last activity for records without dates', () => {
    expect(featureLines([status({}, new Date(0))])[0]).toMatch(/ {2}unknown$/)
    expect(featureDetail(status({}, new Date(0)), [])[0]).toBe('feature invoices · last activity unknown')
  })

  it('describes each ticket state', () => {
    const detail = featureDetail(
      status({
        delivering: true,
        tickets: [
          { ticket: id.FIRST_TICKET, state: 'not started', after: [] },
          { ticket: id.SECOND_TICKET, state: 'not started', after: [id.FIRST_TICKET, id.THIRD_TICKET] },
          { ticket: id.THIRD_TICKET, state: 'running', step: id.defaultStep('implement'), attempt: 2, crashes: 1 },
          { ticket: TicketId.parse('04'), state: 'running', step: id.defaultStep('implement'), attempt: 1, crashes: 2 },
          {
            ticket: TicketId.parse('05'),
            state: 'waiting',
            step: id.defaultStep('human-review'),
            on: 'human',
            accepts: [],
          },
          {
            ticket: TicketId.parse('06'),
            state: 'waiting',
            step: id.defaultStep('implement'),
            on: 'answers',
            decisions: [],
          },
          {
            ticket: TicketId.parse('07'),
            state: 'waiting',
            step: id.defaultStep('validate'),
            on: 'retry',
            error: 'the runner stopped',
          },
          { ticket: TicketId.parse('08'), state: 'waiting', step: id.defaultStep('validate'), on: 'retry' },
        ],
      }),
      [],
    )
    // The commands under the waiting tickets are the test above's.
    expect(detail.filter((line) => !line.trimStart().startsWith('bernard resume')).slice(2, 11)).toEqual([
      '  the feature: upstream steps done',
      '  ticket 01: not started',
      '  ticket 02: not started, after 01, 03',
      '  ticket 03: implement #2 left by a stopped run, no result recorded (1 crash)',
      '  ticket 04: implement #1 left by a stopped run, no result recorded (2 crashes)',
      '  ticket 05: waiting on a human at human-review',
      '  ticket 06: waiting on the decisions of implement',
      '  ticket 07: validate waiting for a retry: the runner stopped',
      '  ticket 08: validate waiting for a retry',
    ])
  })

  it('tells how to carry a stopped run on only while a step is in progress', () => {
    const waiting = featureDetail(
      status({ upstream: { state: 'waiting', step: id.defaultStep('spec'), on: 'human', accepts: [] } }),
      [],
    )
    expect(waiting.join('\n')).not.toContain('carries a stopped run on')
  })
})
