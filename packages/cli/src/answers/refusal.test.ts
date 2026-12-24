import { DecisionId, StepId, TicketId } from '@bernard/contracts/ids'
import { type FeatureStanding, FeatureView } from '@bernard/orchestrator/status/feature-view'
import type { WaitingView } from '@bernard/orchestrator/status/standing'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { refusal } from './refusal.ts'
import { rerunQuestion, waitLines } from './waits.ts'

const FLAGS = ['-C', 'apps/one', '-m', 'sonnet', '-y']
const RESUME = 'bernard resume invoices -C apps/one -m sonnet -y'
const answersOf = (answers: Record<string, string>) =>
  new Map(Object.entries(answers).map(([id, text]) => [DecisionId.parse(id), text]))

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

describe('checking a human event against the records', () => {
  it('takes an event the actor waits on', () => {
    expect(
      refusal(view, { sent: { ticket: id.FIRST_TICKET, event: { type: 'gate.approved' } }, flags: FLAGS }),
    ).toBeUndefined()
    expect(
      refusal(view, { sent: { ticket: id.FIRST_TICKET, event: { type: 'pr.merged' } }, flags: FLAGS }),
    ).toBeUndefined()
    expect(refusal(view, { sent: { ticket: id.THIRD_TICKET, event: { type: 'retry' } }, flags: FLAGS })).toBeUndefined()
    expect(
      refusal(view, { sent: { ticket: id.THIRD_TICKET, event: { type: 'allow', paths: ['a'] } }, flags: FLAGS }),
    ).toBeUndefined()
    expect(
      refusal(view, {
        sent: {
          ticket: id.SECOND_TICKET,
          event: { type: 'decisions.answered', answers: answersOf({ currency: 'EUR' }) },
        },
        flags: FLAGS,
      }),
    ).toBeUndefined()
  })

  describe('--from', () => {
    const steps = ['implement', 'validate'].map((step) => StepId.parse(step))
    const retried = new FeatureView({
      ...standing,
      tickets: [
        ...view.tickets.slice(0, 2),
        {
          ticket: id.THIRD_TICKET,
          state: 'waiting',
          step: id.defaultStep('validate'),
          on: 'retry',
          graph: 'ticket',
          retrySteps: steps,
        },
        ...view.tickets.slice(3),
        { ticket: TicketId.parse('06'), state: 'done' },
      ],
    })
    const from = (ticket: string, step: string) => ({
      sent: { ticket: TicketId.parse(ticket), event: { type: 'retry' as const, from: StepId.parse(step) } },
      flags: FLAGS,
    })

    it('takes a retry from a step the waiting ticket can be retried from', () => {
      expect(refusal(retried, from('03', 'implement'))).toBeUndefined()
    })

    it('refuses a step outside the list, with the steps there are', () => {
      expect(refusal(retried, from('03', 'human-review'))).toBe(
        `human-review is no run step of ticket: it has implement, validate. Answer it with:\n  ${RESUME} -t 03 --retry`,
      )
    })

    it('refuses a retry from a step of an actor that offers no step to retry from', () => {
      expect(refusal(view, from('03', 'implement'))).toBe(
        `ticket 03 takes no --from: it offers no step to retry from. Answer it with:\n  ${RESUME} -t 03 --retry`,
      )
    })

    it('refuses a ticket that runs, waits for answers, waits at a gate or is done', () => {
      expect(refusal(retried, from('04', 'implement'))).toContain('ticket 04 waits on no human')
      expect(refusal(retried, from('02', 'implement'))).toContain('ticket 02 waits for no retry')
      expect(refusal(retried, from('01', 'implement'))).toContain('ticket 01 waits for no retry')
      expect(refusal(retried, from('06', 'implement'))).toContain('ticket 06 waits on no human: DONE')
    })
  })

  it('refuses an allowance to a ticket that waits at a gate, with the commands that fit', () => {
    expect(
      refusal(view, { sent: { ticket: id.FIRST_TICKET, event: { type: 'allow', paths: ['a'] } }, flags: FLAGS }),
    ).toBe(
      [
        'ticket 01 waits for no allowance: waiting on a human at human-review. Answer it with:',
        `  ${RESUME} -t 01 --approve`,
        `  ${RESUME} -t 01 --merged`,
      ].join('\n'),
    )
  })

  it("refuses an allowance to the feature's own step, which holds for one ticket", () => {
    const parked = new FeatureView({
      feature: id.FEATURE,
      upstream: { state: 'waiting', step: id.defaultStep('implement'), on: 'retry' },
      tickets: [],
    })
    expect(refusal(parked, { sent: { event: { type: 'allow', paths: ['a'] } }, flags: FLAGS })).toBe(
      [
        "the feature's steps take no allowance: it holds for one ticket, add --ticket. Answer it with:",
        `  ${RESUME} --retry`,
      ].join('\n'),
    )
  })

  const elsewhere = [
    '. Waiting on a human:',
    '  ticket 01: waiting on a human at human-review',
    `    ${RESUME} -t 01 --approve`,
    `    ${RESUME} -t 01 --merged`,
    '  ticket 02: waiting on the decisions of implement',
    '    currency: Which currency? Chosen: EUR (or USD)',
    `    ${RESUME} -t 02 --keep`,
    `    ${RESUME} -t 02 --answer currency="<text>"`,
    '  ticket 03: validate waiting for a retry: tests red',
    `    ${RESUME} -t 03 --retry`,
  ].join('\n')

  it('refuses a ticket the feature does not have, with what waits on a human', () => {
    expect(refusal(view, { sent: { ticket: TicketId.parse('09'), event: { type: 'retry' } }, flags: FLAGS })).toBe(
      `feature invoices has no ticket 09: its tickets are 01, 02, 03, 04, 05${elsewhere}`,
    )
    const upstream = new FeatureView({ feature: id.FEATURE, upstream: { state: 'done' }, tickets: [] })
    expect(refusal(upstream, { sent: { ticket: id.FIRST_TICKET, event: { type: 'retry' } }, flags: FLAGS })).toBe(
      'feature invoices has no tickets yet',
    )
  })

  it('refuses an actor that waits on no human, with where it stands and what waits on a human', () => {
    expect(refusal(view, { sent: { ticket: TicketId.parse('04'), event: { type: 'retry' } }, flags: FLAGS })).toBe(
      `ticket 04 waits on no human: implement #2 left by a stopped run, no result recorded${elsewhere}`,
    )
    expect(refusal(view, { sent: { event: { type: 'gate.approved' } }, flags: FLAGS })).toBe(
      `the feature waits on no human: upstream steps done${elsewhere}`,
    )
  })

  it('refuses an actor whose step crashed after the event that started it, with the resume that rejoins it', () => {
    const crashed = new FeatureView({
      ...standing,
      tickets: view.tickets.map((ticket) =>
        ticket.ticket === '04' && ticket.state === 'running' ? { ...ticket, startedOn: 'retry' } : ticket,
      ),
    })

    expect(refusal(crashed, { sent: { ticket: TicketId.parse('04'), event: { type: 'retry' } }, flags: FLAGS })).toBe(
      `ticket 04 waits on no human: implement #2 left by a stopped run after its retry, no result recorded. \`${RESUME}\` rejoins it when its supervisor still runs it, or runs it again${elsewhere}`,
    )
    expect(rerunQuestion(crashed, TicketId.parse('04'))).toBe(
      'ticket 04: implement #2 left by a stopped run after its retry, no result recorded.\nRejoin or run implement #2 again? [Y/n] ',
    )
    expect(rerunQuestion(view, TicketId.parse('04'))).toBeUndefined()
  })

  it('words a step the driving process runs as in progress, not as left by a stopped run', () => {
    const sent = { ticket: TicketId.parse('04'), event: { type: 'gate.approved' } } as const

    expect(refusal(view, { sent, flags: FLAGS, driven: true })).toContain(
      'ticket 04 waits on no human: implement #2 in progress',
    )
    expect(refusal(view, { sent, flags: FLAGS })).toContain(
      'ticket 04 waits on no human: implement #2 left by a stopped run',
    )
  })

  it('refuses an event the actor does not wait on, with the commands that fit', () => {
    expect(refusal(view, { sent: { ticket: id.FIRST_TICKET, event: { type: 'retry' } }, flags: FLAGS })).toBe(
      [
        'ticket 01 waits for no retry: waiting on a human at human-review. Answer it with:',
        `  ${RESUME} -t 01 --approve`,
        `  ${RESUME} -t 01 --merged`,
      ].join('\n'),
    )
  })

  it('refuses a merge at a gate with no pull request, with the commands that fit', () => {
    const approving = new FeatureView({
      feature: id.FEATURE,
      upstream: {
        state: 'waiting',
        step: id.defaultStep('plan'),
        on: 'human',
        accepts: ['gate.approved', 'gate.changesRequested'],
      },
      tickets: [],
    })
    expect(refusal(approving, { sent: { event: { type: 'pr.merged' } }, flags: FLAGS })).toBe(
      [
        'the feature waits for no merged pull request: waiting on a human at plan. Answer it with:',
        `  ${RESUME} --approve`,
        `  ${RESUME} --request-changes "<feedback>"`,
      ].join('\n'),
    )
  })

  it('refuses a change request at a gate that sends none back', () => {
    expect(
      refusal(view, {
        sent: { ticket: id.FIRST_TICKET, event: { type: 'gate.changesRequested', feedback: 'rename it' } },
        flags: FLAGS,
      }),
    ).toBe(
      [
        'the human-review gate of ticket 01 sends no change request back: the team acts on its review itself. Answer it with:',
        `  ${RESUME} -t 01 --approve`,
        `  ${RESUME} -t 01 --merged`,
      ].join('\n'),
    )
  })

  it('refuses an answer to an unknown decision, and answers that leave a decision unanswered', () => {
    const answer = (answers: Record<string, string>) =>
      refusal(view, {
        sent: { ticket: id.SECOND_TICKET, event: { type: 'decisions.answered', answers: answersOf(answers) } },
        flags: FLAGS,
      })
    const fits = [
      '. Answer it with:',
      '  currency: Which currency? Chosen: EUR (or USD)',
      `  ${RESUME} -t 02 --keep`,
      `  ${RESUME} -t 02 --answer currency="<text>"`,
    ].join('\n')
    expect(answer({ currency: 'EUR', vat: 'yes' })).toBe(`ticket 02 has no decision vat${fits}`)
    expect(answer({})).toBe(`ticket 02 leaves decisions unanswered: currency${fits}`)
  })

  it('names the unknown decision first when the answers also leave one unanswered', () => {
    const driven = refusal(view, {
      sent: { ticket: id.SECOND_TICKET, event: { type: 'decisions.answered', answers: answersOf({ vat: 'yes' }) } },
      flags: FLAGS,
    })
    expect(driven).toContain('ticket 02 has no decision vat')
  })
})

describe('checking a kept decision against the records', () => {
  it('takes keeping every choice of an actor waiting on its decisions', () => {
    expect(
      refusal(view, { sent: { ticket: id.SECOND_TICKET, event: { type: 'decisions.confirmed' } }, flags: FLAGS }),
    ).toBeUndefined()
  })

  it('refuses keeping the choices of an actor that waits on something else', () => {
    expect(
      refusal(view, { sent: { ticket: id.THIRD_TICKET, event: { type: 'decisions.confirmed' } }, flags: FLAGS }),
    ).toBe(
      [
        'ticket 03 waits for no kept decisions: validate waiting for a retry: tests red. Answer it with:',
        `  ${RESUME} -t 03 --retry`,
      ].join('\n'),
    )
  })
})

describe('checking a block against the records', () => {
  const block = { type: 'block', reason: 'wait for the design' } as const
  const blocked: WaitingView = {
    state: 'waiting',
    step: id.defaultStep('validate'),
    on: 'retry',
    reason: 'wait for the design',
  }
  const parked = new FeatureView({
    feature: id.FEATURE,
    upstream: { state: 'done' },
    tickets: [
      { ticket: id.FIRST_TICKET, ...blocked },
      { ticket: id.SECOND_TICKET, state: 'done' },
      { ticket: id.THIRD_TICKET, state: 'not started', after: [id.FIRST_TICKET, id.SECOND_TICKET] },
      { ticket: TicketId.parse('04'), state: 'not started', after: [] },
      {
        ticket: TicketId.parse('10'),
        state: 'waiting',
        step: id.defaultStep('human-review'),
        on: 'human',
        accepts: ['gate.approved'],
      },
      {
        ticket: TicketId.parse('11'),
        state: 'waiting',
        step: id.defaultStep('implement'),
        on: 'answers',
        decisions: [decision],
      },
      {
        ticket: TicketId.parse('12'),
        state: 'waiting',
        step: id.defaultStep('validate'),
        on: 'retry',
        error: 'tests red',
      },
      { ticket: TicketId.parse('13'), state: 'running', step: id.defaultStep('implement'), attempt: 2, crashes: 0 },
    ],
  })

  it('words a block as the step blocked by a human, with the reason and the command that retries it', () => {
    expect(waitLines(parked, FLAGS).slice(0, 2)).toEqual([
      'ticket 01: validate blocked by a human: wait for the design',
      `  ${RESUME} -t 01 --retry`,
    ])
  })

  it.each([
    ['waiting on a human', '10'],
    ['waiting on answers', '11'],
    ['failed', '12'],
    ['running', '13'],
  ])('takes a block for a ticket that is %s', (_, ticket) => {
    expect(refusal(parked, { sent: { ticket, event: block }, flags: FLAGS })).toBeUndefined()
  })

  it('takes a block for a feature whose tickets are not all done', () => {
    expect(refusal(parked, { sent: { event: block }, flags: FLAGS })).toBeUndefined()
  })

  it('refuses a ticket that is done', () => {
    expect(refusal(parked, { sent: { ticket: id.SECOND_TICKET, event: block }, flags: FLAGS })).toBe(
      'ticket 02 is DONE: nothing to block',
    )
  })

  it('refuses a ticket that has not started, naming its dependencies', () => {
    expect(refusal(parked, { sent: { ticket: id.THIRD_TICKET, event: block }, flags: FLAGS })).toBe(
      'ticket 03 has not started, it waits for 01, 02: block the feature to hold it back',
    )
  })

  it('refuses a ticket that has not started and depends on nothing', () => {
    expect(refusal(parked, { sent: { ticket: TicketId.parse('04'), event: block }, flags: FLAGS })).toBe(
      'ticket 04 has not started: block the feature to hold it back',
    )
  })

  it('refuses a ticket a human blocked already, with the command that revives it', () => {
    expect(
      refusal(parked, { sent: { ticket: id.FIRST_TICKET, event: { ...block, reason: 'other' } }, flags: FLAGS }),
    ).toBe(
      `ticket 01 is already blocked, validate blocked by a human: wait for the design. Revive it with:\n  ${RESUME} -t 01 --retry`,
    )
  })

  it('refuses a feature with nothing left to block', () => {
    const delivered = new FeatureView({
      feature: id.FEATURE,
      upstream: { state: 'done' },
      tickets: [{ ticket: id.FIRST_TICKET, state: 'done' }],
    })
    expect(refusal(delivered, { sent: { event: block }, flags: FLAGS })).toBe(
      'feature invoices has nothing left to block: every step is done',
    )
  })

  it('refuses a feature a human blocked already', () => {
    const held = new FeatureView({
      feature: parked.feature,
      tickets: parked.tickets,
      upstream: { state: 'waiting', step: StepId.parse('tickets'), on: 'retry', reason: 'x' },
    })
    expect(refusal(held, { sent: { event: block }, flags: FLAGS })).toContain(
      'the feature is already blocked, tickets blocked by a human: x',
    )
  })

  it('refuses a ticket the feature does not have', () => {
    expect(refusal(parked, { sent: { ticket: '99', event: block }, flags: FLAGS })).toContain(
      'feature invoices has no ticket 99',
    )
  })
})
