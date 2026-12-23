import { describe, expect, it } from 'vitest'
import { PipelineSchema } from '#contracts/pipeline/pipeline.ts'
import { agentStep } from './agent.ts'

describe('the lanes of a parallel step in a pipeline', () => {
  const graph = {
    start: 'implement',
    steps: {
      implement: agentStep({ onPass: 'checks' }),
      checks: { parallel: ['validate', 'code-review'], onPass: 'report', onFail: 'implement' },
      validate: agentStep({}),
      'code-review': agentStep({}),
      report: agentStep({ onPass: 'DONE' }),
    },
  }
  const problems = (pipeline: Record<string, unknown>) =>
    PipelineSchema.safeParse(pipeline).error?.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`) ?? []
  const scoped = (scopes: Record<string, string[]>) => ({
    scopes: Object.fromEntries(Object.entries(scopes).map(([step, write]) => [step, { write }])),
    delivery: { graphs: { ticket: graph } },
  })

  it('accepts lanes whose write scopes do not overlap', () => {
    expect(problems(scoped({ validate: ['src/a/**'], 'code-review': ['src/b/**'] }))).toEqual([])
  })

  it('refuses lanes whose write scopes overlap', () => {
    expect(problems(scoped({ validate: ['src/**'], 'code-review': ['src/a/**'] }))).toEqual([
      'delivery.graphs.ticket.steps.checks.parallel: the write scopes of the lanes "validate" and "code-review" overlap: "src/**" and "src/a/**"',
    ])
  })

  it('refuses lanes whose scopes overlap through the leaves of a segment call', () => {
    const segments = {
      review: {
        start: 'code-review',
        exits: ['reviewed'],
        steps: { 'code-review': agentStep({ onPass: 'reviewed' }) },
      },
    }
    const withCall = {
      segments,
      graphs: {
        ticket: {
          ...graph,
          steps: {
            ...graph.steps,
            'code-review': { segment: 'review', exits: { reviewed: 'checks' } },
          },
        },
      },
    }
    expect(
      problems({
        scopes: { validate: { write: ['src/**'] }, 'code-review--code-review': { write: ['src/a/**'] } },
        delivery: withCall,
      }),
    ).toEqual([
      'delivery.graphs.ticket.steps.checks.parallel: the write scopes of the lanes "validate" and "code-review--code-review" overlap: "src/**" and "src/a/**"',
    ])
  })

  it('accepts a read-only lane next to a scoped one', () => {
    expect(problems(scoped({ validate: ['src/**'] }))).toEqual([])
  })
})
