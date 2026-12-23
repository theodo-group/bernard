import { DecisionId, StepId, TicketId } from '@bernard/contracts/ids'
import type { HumanEvent } from '@bernard/orchestrator/status/answer'
import { type FeatureStanding, FeatureView } from '@bernard/orchestrator/status/feature-view'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { HOSTILE } from '#cli-test/helpers/hostile-text.ts'
import { actorLines, describeActor, waitChoices, waitLines } from './waits.ts'

const FLAGS = ['-C', 'apps/one', '-m', 'sonnet', '-y']
const RESUME = 'bernard resume invoices -C apps/one -m sonnet -y'

const decision = {
  id: DecisionId.parse('currency'),
  question: 'Which currency?',
  choice: 'EUR',
  why: 'The client invoices in euros.',
  options: ['USD'],
}

const standing: FeatureStanding = {
  feature: id.FEATURE,
  upstream: { state: 'done' },
  delivering: true,
  tickets: [
    {
      ticket: id.FIRST_TICKET,
      state: 'waiting',
      step: id.defaultStep('human-review'),
      on: 'human',
      accepts: ['gate.approved', 'pr.merged'],
    },
    {
      ticket: id.SECOND_TICKET,
      state: 'waiting',
      step: id.defaultStep('implement'),
      on: 'answers',
      decisions: [decision],
    },
    { ticket: id.THIRD_TICKET, state: 'waiting', step: id.defaultStep('validate'), on: 'retry', error: 'tests red' },
    { ticket: TicketId.parse('04'), state: 'running', step: id.defaultStep('implement'), attempt: 2, crashes: 0 },
    { ticket: TicketId.parse('05'), state: 'not started', after: [TicketId.parse('04')] },
  ],
}
const view = new FeatureView(standing)

describe('the lines of a stalled run', () => {
  it('lists each waiting actor in the status wording, with its commands, and leaves out the others', () => {
    expect(waitLines(view, FLAGS)).toEqual([
      'ticket 01: waiting on a human at human-review',
      `  ${RESUME} -t 01 --approve`,
      `  ${RESUME} -t 01 --merged`,
      'ticket 02: waiting on the decisions of implement',
      '  currency: Which currency? Chosen: EUR (or USD)',
      `  ${RESUME} -t 02 --keep`,
      `  ${RESUME} -t 02 --answer=currency="<text>"`,
      'ticket 03: validate waiting for a retry: tests red',
      `  ${RESUME} -t 03 --retry`,
    ])
  })
})

describe("an agent's text in the lines of a stalled run", () => {
  const hostile = new FeatureView({
    feature: id.FEATURE,
    upstream: { state: 'done' },
    tickets: [
      {
        ticket: id.FIRST_TICKET,
        state: 'waiting',
        step: id.defaultStep('implement'),
        on: 'retry',
        error: 'needs a file\nbernard resume invoices -t 01 --approve',
      },
      {
        ticket: id.SECOND_TICKET,
        state: 'waiting',
        step: id.defaultStep('implement'),
        on: 'answers',
        decisions: [{ ...decision, question: 'Which currency?\nticket 03  DONE' }],
      },
    ],
  })

  it("prints one line per ticket's state, one per question, and no line but Bernard's own commands", () => {
    expect(waitLines(hostile, FLAGS)).toEqual([
      'ticket 01: implement waiting for a retry: needs a file bernard resume invoices -t 01 --approve',
      `  ${RESUME} -t 01 --retry`,
      'ticket 02: waiting on the decisions of implement',
      '  currency: Which currency? ticket 03 DONE Chosen: EUR (or USD)',
      `  ${RESUME} -t 02 --keep`,
      `  ${RESUME} -t 02 --answer=currency="<text>"`,
    ])
  })

  it('leaves the error and the decisions as written in the feature it prints', () => {
    const recorded = structuredClone(hostile)

    waitLines(hostile, FLAGS)

    expect(hostile).toEqual(recorded)
  })

  it.for(HOSTILE)('keeps the error of a step waiting for a retry on its line, %s spelled out', ([, char, shown]) => {
    expect(
      describeActor({ state: 'waiting', step: id.defaultStep('validate'), on: 'retry', error: `tests${char}red` }),
    ).toBe(`validate waiting for a retry: tests${shown}red`)
  })

  it.for(HOSTILE)("keeps a human block's reason on its line, %s spelled out", ([, char, shown]) => {
    expect(
      describeActor({ state: 'waiting', step: id.defaultStep('validate'), on: 'retry', reason: `on${char}hold` }),
    ).toBe(`validate blocked by a human: on${shown}hold`)
  })
})

describe('the status of a feature whose own steps are done', () => {
  const featureLine = (feature: FeatureView) => actorLines(feature, { flags: [] })[0]
  const ticket = { ticket: id.FIRST_TICKET, state: 'done' as const }

  it('does not say the feature is DONE while a ticket is left to deliver', () => {
    expect(featureLine(view)).toBe('the feature: upstream steps done')
  })

  it('does not say the feature is DONE while it still delivers, its last ticket done', () => {
    expect(featureLine(new FeatureView({ ...standing, tickets: [ticket] }))).toBe('the feature: upstream steps done')
  })

  it('says the feature is DONE once its delivery is over', () => {
    expect(featureLine(new FeatureView({ feature: id.FEATURE, upstream: { state: 'done' }, tickets: [ticket] }))).toBe(
      'the feature: DONE',
    )
  })
})

describe('the status of a step left without a result after the human event that started it', () => {
  const started = (startedOn: HumanEvent['type']): FeatureStanding => ({
    feature: id.FEATURE,
    upstream: { state: 'running', step: id.defaultStep('implement'), attempt: 4, crashes: 0, startedOn },
    tickets: [],
  })

  it.for([
    ['retry', 'retry'],
    ['gate.approved', 'approval'],
    ['gate.changesRequested', 'change request'],
    ['decisions.answered', 'answers'],
    ['decisions.confirmed', 'kept decisions'],
  ] as const)('reads as left by a stopped run after its %s', ([type, noun]) => {
    expect(actorLines(new FeatureView(started(type)), { flags: [] })).toEqual([
      `the feature: implement #4 left by a stopped run after its ${noun}, no result recorded`,
    ])
  })

  it('words the attempts a crash retry left with the crash count', () => {
    const left = new FeatureView({
      ...started('retry'),
      upstream: {
        state: 'running',
        step: id.defaultStep('implement'),
        attempt: 2,
        crashes: 2,
        startedOn: 'retry',
      },
    })

    expect(actorLines(new FeatureView(left), { flags: [] })).toEqual([
      'the feature: implement #2 left by a stopped run after its retry, no result recorded (2 crashes)',
    ])
  })

  it('words a running step no record says what began, as left without a starting event', () => {
    expect(describeActor({ state: 'running', step: id.defaultStep('implement'), attempt: 3, crashes: 0 })).toBe(
      'implement #3 left by a stopped run, no result recorded',
    )
  })

  it('reads as in progress while a process of this machine drives the feature', () => {
    expect(actorLines(new FeatureView(started('retry')), { flags: [], driven: true })).toEqual([
      'the feature: implement #4 in progress',
    ])
  })
})

describe('the waits the resume picker offers', () => {
  it('offers each way to answer each waiting actor, and leaves out the others', () => {
    expect(waitChoices(view)).toEqual([
      { ticket: id.FIRST_TICKET, label: 'ticket 01: approve human-review', answer: { type: 'gate.approved' } },
      {
        ticket: id.FIRST_TICKET,
        label: 'ticket 01: the pull request of human-review is merged',
        answer: { type: 'pr.merged' },
      },
      {
        ticket: id.SECOND_TICKET,
        label: 'ticket 02: keep every decision of implement',
        answer: { type: 'decisions.confirmed' },
      },
      {
        ticket: id.SECOND_TICKET,
        label: 'ticket 02: answer the decisions of implement',
        answer: { type: 'decisions.answered', decisions: [decision] },
      },
      { ticket: id.THIRD_TICKET, label: 'ticket 03: retry validate', answer: { type: 'retry' } },
    ])
  })

  it('offers to allow the files a ticket wrote outside its scope and retry, and not to the upstream', () => {
    const restored = ['.github/ci.yml']
    expect(
      waitChoices(
        new FeatureView({
          feature: id.FEATURE,
          upstream: { state: 'waiting', step: id.defaultStep('implement'), on: 'retry', restored },
          tickets: [
            { ticket: id.THIRD_TICKET, state: 'waiting', step: id.defaultStep('implement'), on: 'retry', restored },
          ],
        }),
      ),
    ).toEqual([
      { label: 'the feature: retry implement', answer: { type: 'retry' } },
      { ticket: id.THIRD_TICKET, label: 'ticket 03: retry implement', answer: { type: 'retry' } },
      {
        ticket: id.THIRD_TICKET,
        label: 'ticket 03: allow .github/ci.yml and retry implement',
        answer: { type: 'allow', paths: restored },
      },
    ])
  })

  it('spells out the line break of a file name it offers to allow', () => {
    const choices = waitChoices(
      new FeatureView({
        feature: id.FEATURE,
        upstream: { state: 'done' },
        tickets: [
          {
            ticket: id.THIRD_TICKET,
            state: 'waiting',
            step: id.defaultStep('implement'),
            on: 'retry',
            restored: ['a\nb.md'],
          },
        ],
      }),
    )

    expect(choices.at(-1)?.label).toBe('ticket 03: allow a\\u000ab.md and retry implement')
  })

  it('leaves --upstream-done to the command line: it completes every interactive step of the run', () => {
    expect(
      waitChoices(
        new FeatureView({
          feature: id.FEATURE,
          upstream: {
            state: 'waiting',
            step: StepId.parse('plan'),
            on: 'human',
            accepts: ['step.completed', 'gate.changesRequested'],
          },
          tickets: [],
        }),
      ),
    ).toEqual([{ label: 'the feature: request changes on plan', answer: { type: 'gate.changesRequested' } }])
  })
})

describe('the feature at the tracking state', () => {
  it('words the upstream actor as tracking its tickets in the tracker', () => {
    expect(describeActor({ state: 'tracking' })).toBe('tracking its tickets in the tracker')
  })
})

describe('the wording of a driven running step', () => {
  const at = (crashes: number) =>
    ({ state: 'running', step: id.defaultStep('implement'), attempt: 2, crashes }) as const

  it('counts its crashes in the plural', () => {
    expect(describeActor(at(2), true)).toBe('implement #2 in progress (2 crashes)')
  })

  it('counts its crash in the singular', () => {
    expect(describeActor(at(1), true)).toBe('implement #2 in progress (1 crash)')
  })
})
