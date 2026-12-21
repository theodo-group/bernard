import type { RecordLine } from '@bernard/orchestrator/record/layout'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { publishes } from './feature-documents.ts'

const step = id.defaultStep('plan')
const passed = { result: 'passed' as const, openQuestions: [] }

describe('the lines that publish the documents of an upstream step', () => {
  it.each<{ title: string; line: RecordLine; publishing: boolean }>([
    {
      title: 'the result of a passed step',
      line: { kind: 'result', step, attempt: 1, outcome: passed },
      publishing: true,
    },
    {
      title: 'the scope check that settled a passed step',
      line: { kind: 'scope', step, attempt: 1, outcome: passed },
      publishing: true,
    },
    {
      title: 'a human completing a step',
      line: { kind: 'event', event: { type: 'step.completed', outcome: passed } },
      publishing: true,
    },
    {
      title: 'the result of a blocked step',
      line: { kind: 'result', step, attempt: 1, outcome: { ...passed, result: 'blocked' } },
      publishing: false,
    },
    {
      title: 'the result of a passed step whose scope check is pending',
      line: { kind: 'result', step, attempt: 1, outcome: passed, scopeCheck: { checkpoint: 'start' } },
      publishing: false,
    },
    {
      title: 'a scope check that holds an error',
      line: { kind: 'scope', step, attempt: 1, error: 'git failed' },
      publishing: false,
    },
    { title: 'a retry', line: { kind: 'event', event: { type: 'retry' } }, publishing: false },
    { title: 'a crash', line: { kind: 'crash', step, attempt: 1, error: 'stopped' }, publishing: false },
  ])('$title: publishes $publishing', ({ line, publishing }) => {
    expect(publishes(line)).toBe(publishing)
  })
})
