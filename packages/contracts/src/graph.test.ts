import { describe, expect, it } from 'vitest'
import { agentStep } from '#contracts-test/agent.ts'
import { passPath } from './graph.ts'
import { PipelineDefinitionSchema, upstreamGraph } from './pipeline.ts'

describe('the pass path of a graph', () => {
  const pathOf = (start: string, steps: Record<string, unknown>) =>
    passPath(
      upstreamGraph({
        upstream: PipelineDefinitionSchema.shape.upstream.parse({ start, steps }),
        delivery: { segments: {} },
      }),
    )

  it('follows onPass from start to the terminal', () => {
    const steps = { plan: agentStep({ onPass: 'tickets' }), tickets: agentStep({ onPass: 'DELIVER' }) }
    expect(pathOf('plan', steps)).toEqual({ path: ['plan', 'tickets'], rest: [] })
  })

  it('follows onPass from start to DONE in an upstream that ends the feature', () => {
    const steps = {
      audit: { skill: 'audit', onPass: 'audit-review' },
      'audit-review': { gate: true, onPass: 'report', onChanges: 'audit' },
      report: { skill: 'report', onPass: 'DONE' },
    }
    expect(pathOf('audit', steps)).toEqual({ path: ['audit', 'audit-review', 'report'], rest: [] })
  })

  it('lists the steps off the pass path after it, in declaration order', () => {
    const steps = {
      rework: agentStep({ onPass: 'review' }),
      plan: agentStep({ onPass: 'review', onFail: 'salvage' }),
      review: { gate: true, onPass: 'tickets', onChanges: 'rework' },
      salvage: agentStep({ onPass: 'tickets' }),
      tickets: agentStep({ onPass: 'DELIVER' }),
    }
    expect(pathOf('plan', steps)).toEqual({ path: ['plan', 'review', 'tickets'], rest: ['rework', 'salvage'] })
  })

  it('stops when onPass comes back to a step already seen', () => {
    const steps = {
      first: agentStep({ onPass: 'second' }),
      second: agentStep({ onPass: 'first' }),
      tickets: agentStep({ onPass: 'DELIVER' }),
    }
    expect(pathOf('first', steps)).toEqual({ path: ['first', 'second'], rest: ['tickets'] })
  })
})
