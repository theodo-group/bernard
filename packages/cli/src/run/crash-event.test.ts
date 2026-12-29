import { id } from '@bernard/testing/ids'
import { aStepRequest } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import { crashEvent } from './crash-event.ts'
import { attemptKey } from './trace.ts'

const request = aStepRequest({ step: id.defaultStep('implement'), attempt: 2 })
const error = new Error('the session exited')

describe('the trace event of a crashed step', () => {
  it('ends the step with its error while its runner reported no end', () => {
    expect(crashEvent(request, { error, ended: new Set() })).toEqual({
      type: 'step.end',
      request,
      error: 'the session exited',
    })
  })

  it('words the warning of a feature step with no ticket', () => {
    const { ticket: _, ...upstream } = aStepRequest({ step: id.defaultStep('plan'), attempt: 1 })

    expect(crashEvent(upstream, { error, ended: new Set([attemptKey(upstream)]) })).toEqual({
      type: 'warning',
      message: 'feature: plan #1 crashed after its runner reported it: the session exited',
    })
  })

  it('warns once its runner reported the end of the step', () => {
    expect(crashEvent(request, { error, ended: new Set([attemptKey(request)]) })).toEqual({
      type: 'warning',
      message: 'ticket 01: implement #2 crashed after its runner reported it: the session exited',
    })
  })
})
