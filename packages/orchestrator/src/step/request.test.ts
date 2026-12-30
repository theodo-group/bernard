import { ActorId } from '@bernard/contracts/actor-id'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { DecisionId, StepId, TicketId } from '@bernard/contracts/ids'
import { aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { anAttemptRef } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import type { Decision } from '#orchestrator/status/answer.ts'
import { stepRequest } from './request.ts'
import { requestJson, type StepContext } from './step.ts'

const plan = StepId.parse('plan')
const implement = StepId.parse('implement')
const ticket = TicketId.parse('01')

const aContext = (override: Partial<StepContext> = {}): StepContext => ({
  actorId: new ActorId(id.FEATURE),
  naming: DEFAULT_BRANCH_NAMING,
  pipeline: aPipeline(),
  steps: {},
  allowed: [],
  decisions: [],
  history: [],
  ...override,
})

type AgentDecision = Extract<Decision, { kind: 'agent' }>

const taken = (override: Omit<Partial<AgentDecision>, 'id'> & { id: string }): AgentDecision => ({
  step: plan,
  kind: 'agent',
  attempt: 1,
  question: 'Which currency do the totals use?',
  choice: 'EUR',
  why: 'The client invoices in euros.',
  status: 'confirmed',
  detail: 'Which currency do the totals use? EUR',
  ...override,
  id: DecisionId.parse(override.id),
})

const requestOf = (context: StepContext, step = implement) =>
  stepRequest(context, { step, work: { command: 'true' }, failureClasses: undefined })

describe('the JSON of a request', () => {
  it('names a ticket’s step by a flat feature and ticket', () => {
    const request = requestOf(aContext({ actorId: ActorId.forTicket(id.FEATURE, ticket) }))

    expect(JSON.parse(JSON.stringify(requestJson(request)))).toEqual({
      feature: 'invoices',
      ticket: '01',
      step: 'implement',
      attempt: 1,
      branch: 'ticket/invoices-01',
      baseBranch: 'feat/invoices',
      featureBranch: 'feat/invoices',
      featureBase: 'main',
      command: 'true',
      timeout: 600_000,
    })
  })

  it('names a feature’s own step by its feature, with no ticket', () => {
    const json = JSON.parse(JSON.stringify(requestJson(requestOf(aContext()))))

    expect(json).toMatchObject({ feature: 'invoices', step: 'implement' })
    expect(json).not.toHaveProperty('ticket')
    expect(json).not.toHaveProperty('ref')
  })

  it('names the attempt first, by its feature, its ticket, its step and its number', () => {
    const history = [{ step: implement, ticket, attempt: 1, result: 'failed' as const }]
    const request = requestOf(aContext({ actorId: ActorId.forTicket(id.FEATURE, ticket), history }))

    expect(request.ref).toStrictEqual(anAttemptRef({ step: implement, attempt: 2 }))
    expect(Object.entries(requestJson(request)).slice(0, 4)).toEqual([
      ['feature', 'invoices'],
      ['ticket', '01'],
      ['step', 'implement'],
      ['attempt', 2],
    ])
  })

  it('holds the answers of a step as an object by decision', () => {
    const answers = new Map([[DecisionId.parse('storage'), 'Two tables']])
    const context = aContext({ steps: { [implement]: { crashes: 0, answers } } })

    expect(requestJson(requestOf(context)).answers).toEqual({ storage: 'Two tables' })
  })
})

describe('the decisions a step is told', () => {
  it("holds the feature's decisions, with the human's answer where they changed the choice", () => {
    const context = aContext({
      decisions: [
        taken({ id: 'currency', answer: 'USD', status: 'changed' }),
        taken({ id: 'rounding', question: 'Round each line?', choice: 'No', status: 'taken-alone' }),
      ],
    })

    expect(requestOf(context).decisions).toEqual([
      {
        step: plan,
        id: 'currency',
        question: 'Which currency do the totals use?',
        choice: 'EUR',
        why: 'The client invoices in euros.',
        answer: 'USD',
      },
      { step: plan, id: 'rounding', question: 'Round each line?', choice: 'No', why: 'The client invoices in euros.' },
    ])
  })

  it("holds, for a ticket's step, its feature's decisions then the ticket's own", () => {
    const context = aContext({
      actorId: ActorId.forTicket(id.FEATURE, ticket),
      featureDecisions: [taken({ id: 'currency' })],
      decisions: [taken({ id: 'storage', step: implement, ticket, choice: 'One table' })],
    })

    expect(requestOf(context, StepId.parse('validate')).decisions).toEqual([
      expect.objectContaining({ step: plan, id: 'currency' }),
      expect.objectContaining({ step: implement, ticket, id: 'storage', choice: 'One table' }),
    ])
  })

  it('leaves out the auto-approvals of the gates', () => {
    const approval: Decision = { step: plan, kind: 'auto-approval', detail: 'approved without a human' }

    expect(requestOf(aContext({ decisions: [approval] }))).not.toHaveProperty('decisions')
  })

  it('leaves out the decisions of the step that its answers carry', () => {
    const answers = new Map([[DecisionId.parse('storage'), 'Two tables']])
    const context = aContext({
      steps: { [implement]: { crashes: 0, answers } },
      decisions: [
        taken({ id: 'currency' }),
        taken({ id: 'storage', step: implement, answer: 'Two tables', status: 'changed' }),
      ],
    })

    const request = requestOf(context)

    expect(request.decisions).toEqual([expect.objectContaining({ id: 'currency' })])
    expect(request.answers).toBe(answers)
  })

  it("keeps a feature decision that shares a ticket step's id and an answered decision id", () => {
    const context = aContext({
      actorId: ActorId.forTicket(id.FEATURE, ticket),
      steps: { [implement]: { crashes: 0, answers: new Map([[DecisionId.parse('currency'), 'USD']]) } },
      featureDecisions: [taken({ id: 'currency', step: implement })],
    })

    expect(requestOf(context).decisions).toEqual([expect.objectContaining({ step: implement, id: 'currency' })])
  })

  it('keeps the decisions an earlier attempt of the step took once its answers are cleared', () => {
    const context = aContext({ decisions: [taken({ id: 'storage', step: implement })] })

    expect(requestOf(context).decisions).toEqual([expect.objectContaining({ step: implement, id: 'storage' })])
  })

  it('holds no decisions before any is taken', () => {
    expect(requestOf(aContext())).not.toHaveProperty('decisions')
  })
})
