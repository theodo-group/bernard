import { ActorId } from '@bernard/contracts/actor-id'
import { StepId, type TicketId } from '@bernard/contracts/ids'
import { id } from '@bernard/testing/ids'
import { anAttemptRef } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import { commandOutcome } from '#orchestrator/session/command-step.ts'

const outcomeOf = (code: number, text = '') =>
  commandOutcome({
    code,
    text,
    request: { ref: anAttemptRef({ actorId: new ActorId(id.FEATURE), step: StepId.parse('lint') }), timeout: 90_000 },
    resultFile: 'result.json',
  })

describe('the outcome of a command step', () => {
  it('passes on exit 0, with an empty handoff', () => {
    expect(outcomeOf(0)).toEqual({ outcome: { result: 'passed', decisions: [] }, handoff: {} })
  })

  it('blocks on exit 75', () => {
    expect(outcomeOf(75)).toMatchObject({ outcome: { result: 'blocked', error: 'the command exited with 75' } })
  })

  it('fails on any other exit code, with the class `default`', () => {
    expect(outcomeOf(1)).toMatchObject({ outcome: { result: 'failed', failureClass: 'default' } })
  })

  it.each([
    [124, /timed out after 90 s/],
    [126, /exit 126/],
    [127, /exit 127/],
    [137, /killed, by the timeout of 90 s/],
    [129, /exit 129/],
    [139, /exit 139/],
    [192, /exit 192/],
  ])('crashes on exit %i', (code, reason) => {
    expect(outcomeOf(code)).toEqual({ crash: expect.stringMatching(reason) })
  })

  it.each([128, 193, 255])('fails on exit %i, which no signal gives', (code) => {
    expect(outcomeOf(code)).toMatchObject({ outcome: { result: 'failed' } })
  })

  it('takes the failure class, the error and the handoff from result.json', () => {
    expect(outcomeOf(1, '{"failureClass":"lint","error":"2 errors","handoff":{"errors":2}}')).toEqual({
      outcome: { result: 'failed', failureClass: 'lint', error: '2 errors', decisions: [] },
      handoff: { errors: 2 },
    })
  })

  it('warns of a failure class on exit 0, and leaves it out of the outcome', () => {
    expect(outcomeOf(0, '{"failureClass":"lint"}')).toEqual({
      outcome: { result: 'passed', decisions: [] },
      handoff: {},
      warning: 'lint: failureClass "lint" ignored, the command passed',
    })
  })

  it('crashes on a result.json that is malformed or has an unknown key', () => {
    expect(outcomeOf(1, '{not json')).toEqual({ crash: expect.stringMatching(/result.json is invalid/) })
    expect(outcomeOf(1, '{"summary":"x"}')).toEqual({ crash: expect.stringMatching(/result.json is invalid/) })
  })
})

describe('the outcome of the tickets command', () => {
  const ticketsOf = (text: string, { code = 0, ticket }: { code?: number; ticket?: TicketId } = {}) =>
    commandOutcome({
      code,
      text,
      request: {
        ref: anAttemptRef({ actorId: ActorId.of(id.FEATURE, ticket), step: StepId.parse('tickets') }),
        timeout: 90_000,
      },
      resultFile: 'result.json',
    })

  it('carries the tickets of its handoff', () => {
    const result = ticketsOf('{"handoff":{"tickets":[{"id":"01","dependsOn":[]}]}}')
    expect(result).toMatchObject({ outcome: { result: 'passed', tickets: [{ id: '01', dependsOn: [] }] } })
  })

  it('crashes on tickets that are not tickets', () => {
    expect(ticketsOf('{"handoff":{"tickets":[{"id":1}]}}')).toEqual({
      crash: expect.stringMatching(/the command's tickets are invalid/),
    })
  })

  it('fails, without reading its tickets, on a non-zero exit', () => {
    const result = ticketsOf('{"handoff":{"tickets":"x"}}', { code: 1 })
    expect(result).toMatchObject({ outcome: { result: 'failed' } })
    expect(result).not.toHaveProperty('outcome.tickets')
  })

  it('carries no tickets when its handoff has none', () => {
    expect(ticketsOf('{}')).not.toHaveProperty('outcome.tickets')
  })

  it('leaves the tickets of a handoff alone in a step of a ticket', () => {
    const result = ticketsOf('{"handoff":{"tickets":"x"}}', { code: 0, ticket: id.FIRST_TICKET })
    expect(result).toMatchObject({ outcome: { result: 'passed' }, handoff: { tickets: 'x' } })
    expect(result).not.toHaveProperty('outcome.tickets')
  })

  it('leaves the tickets of a handoff alone in a command step of another name', () => {
    const result = commandOutcome({
      code: 0,
      text: '{"handoff":{"tickets":"x"}}',
      request: {
        ref: anAttemptRef({ actorId: new ActorId(id.FEATURE), step: StepId.parse('scope') }),
        timeout: 90_000,
      },
      resultFile: 'result.json',
    })
    expect(result).toMatchObject({ outcome: { result: 'passed' }, handoff: { tickets: 'x' } })
    expect(result).not.toHaveProperty('outcome.tickets')
  })
})
