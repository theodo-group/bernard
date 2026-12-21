import { describe, expect, it } from 'vitest'
import { HandoffName, SkillName } from './ids.ts'
import { deliveryGraphs, PipelineSchema } from './pipeline.ts'

describe('segments shared between ticket graphs', () => {
  const review = {
    start: 'code-review',
    exits: ['reviewed'],
    steps: {
      'code-review': { onPass: 'reviewed', onFail: 'apply-review', onExhausted: 'reviewed' },
      'apply-review': { onPass: 'code-review' },
    },
  }
  const api = {
    steps: {
      implement: { onPass: 'validate' },
      validate: { onPass: 'review', onFail: 'implement' },
      review: { segment: 'review', exits: { reviewed: 'pull-request' } },
      'pull-request': { skill: 'report', onPass: 'DONE' },
    },
  }
  const expanded = (delivery: Record<string, unknown>, name = 'api') => {
    const parsed = PipelineSchema.parse({ delivery })
    const graph = deliveryGraphs(parsed.delivery)[name]
    if (graph === undefined) {
      throw new Error(`no graph ${name}`)
    }
    return graph
  }

  it('carries the description of the graph it expands', () => {
    const described = { ...api, description: 'the api' }
    expect(expanded({ segments: { review }, graphs: { api: described } }).description).toBe('the api')
    expect(expanded({ segments: { review }, graphs: { api } }).description).toBeUndefined()
  })

  it('expands a call into its own copy of the steps, wired to the exits', () => {
    const graph = expanded({ segments: { review }, graphs: { api } })
    expect(graph.steps.validate).toMatchObject({ onPass: 'review--code-review' })
    expect(graph.steps.review).toBeUndefined()
    expect(graph.steps['review--code-review']).toEqual({
      skill: SkillName.parse('code-review'),
      handoff: HandoffName.parse('code-review'),
      onPass: 'pull-request',
      onFail: 'review--apply-review',
      onExhausted: 'pull-request',
    })
    expect(graph.steps['review--apply-review']).toMatchObject({
      skill: SkillName.parse('apply-review'),
      onPass: 'review--code-review',
    })
  })

  it('keeps the skill a step names, its own name as its handoff, and the graph budget', () => {
    const graph = expanded({
      segments: {
        review: {
          ...review,
          steps: { ...review.steps, 'apply-review': { skill: SkillName.parse('fix'), onPass: 'code-review' } },
        },
      },
      graphs: { api: { ...api, maxFailures: 5 } },
    })
    expect(graph.steps['review--apply-review']).toEqual({
      skill: SkillName.parse('fix'),
      handoff: HandoffName.parse('apply-review'),
      onPass: 'review--code-review',
      onExhausted: 'BLOCK',
    })
    expect(graph.maxFailures).toBe(5)
  })

  it('gives two calls of one segment separate steps', () => {
    const graph = expanded({
      segments: { review },
      graphs: {
        api: {
          steps: {
            implement: { onPass: 'first' },
            first: { segment: 'review', exits: { reviewed: 'second' } },
            second: { segment: 'review', exits: { reviewed: 'wrap' } },
            wrap: { skill: 'report', onPass: 'DONE' },
          },
        },
      },
    })
    expect(Object.keys(graph.steps).sort()).toEqual([
      'first--apply-review',
      'first--code-review',
      'implement',
      'second--apply-review',
      'second--code-review',
      'wrap',
    ])
    expect(graph.steps['first--code-review']).toMatchObject({ onPass: 'second--code-review' })
    expect(graph.steps['second--code-review']).toMatchObject({ onPass: 'wrap' })
  })

  it('wires an exit to BLOCK through onExhausted, and starts at a call', () => {
    const segments = {
      review: {
        ...review,
        exits: ['reviewed', 'abandoned'],
        steps: { ...review.steps, 'code-review': { ...review.steps['code-review'], onExhausted: 'abandoned' } },
      },
    }
    const call = { segment: 'review', exits: { reviewed: 'wrap', abandoned: 'BLOCK' } }
    const graph = expanded({
      segments,
      graphs: { api: { start: 'review', steps: { review: call, wrap: { skill: 'report', onPass: 'DONE' } } } },
    })
    expect(graph.start).toBe('review--code-review')
    expect(graph.steps['review--code-review']).toMatchObject({ onPass: 'wrap', onExhausted: 'BLOCK' })
  })

  it('retargets a gate onChanges and an onFail map under expansion', () => {
    const segment = {
      ...review,
      steps: {
        ...review.steps,
        'code-review': { ...review.steps['code-review'], onPass: 'approve' },
        approve: { gate: true, onPass: 'reviewed', onChanges: 'apply-review' },
      },
    }
    const graph = expanded({
      segments: { review: segment },
      graphs: {
        api: {
          steps: {
            ...api.steps,
            'pull-request': { skill: 'report', onPass: 'DONE', onFail: { regression: 'review' } },
          },
        },
      },
    })
    expect(graph.steps['review--approve']).toMatchObject({ onChanges: 'review--apply-review' })
    expect(graph.steps['pull-request']).toMatchObject({ onFail: { regression: 'review--code-review' } })
  })

  it('records the call and the segment of each expanded step', () => {
    const graph = expanded({ segments: { review }, graphs: { api } })
    expect(graph.origins).toEqual({
      'review--code-review': { call: 'review', segment: 'review' },
      'review--apply-review': { call: 'review', segment: 'review' },
    })
  })
})

describe('a command step', () => {
  it('takes one inside a segment, and expands its copy unchanged', () => {
    const parsed = PipelineSchema.safeParse({
      delivery: {
        segments: {
          check: { start: 'lint', exits: ['ok'], steps: { lint: { command: 'pnpm lint', onPass: 'ok' } } },
        },
        graphs: {
          ticket: {
            start: 'check',
            steps: { check: { segment: 'check', exits: { ok: 'wrap' } }, wrap: { skill: 'report', onPass: 'DONE' } },
          },
        },
      },
    })
    expect(parsed.success).toBe(true)
    const steps = parsed.data && deliveryGraphs(parsed.data.delivery).ticket?.steps
    expect(steps?.['check--lint']).toEqual({
      command: 'pnpm lint',
      onPass: 'wrap',
      onExhausted: 'BLOCK',
    })
  })
})

describe('a parallel step whose lane calls a segment', () => {
  const review = {
    start: 'code-review',
    exits: ['reviewed'],
    steps: {
      'code-review': { onPass: 'reviewed', onFail: 'apply-review' },
      'apply-review': { onPass: 'code-review' },
    },
  }
  const checks = {
    start: 'implement',
    steps: {
      implement: { onPass: 'checks' },
      checks: { parallel: ['validate', 'audit'], onPass: 'pull-request', onFail: { audit: 'implement' } },
      validate: {},
      audit: { segment: 'review', exits: { reviewed: 'checks' } },
      'pull-request': { skill: 'report', onPass: 'DONE' },
    },
  }

  it('rewrites a lane that is a call to the call’s entry, in its parallel list and its onFail keys, and moves the routes of the parallel step', () => {
    const parsed = PipelineSchema.parse({ delivery: { segments: { review }, graphs: { checks } } })
    const graph = deliveryGraphs(parsed.delivery).checks
    expect(graph?.steps.checks).toEqual({
      parallel: ['validate', 'audit--code-review'],
      onPass: 'pull-request',
      onFail: { 'audit--code-review': 'implement' },
      onExhausted: 'BLOCK',
    })
    expect(graph?.steps['audit--code-review']).toMatchObject({ onPass: 'checks', onFail: 'audit--apply-review' })
  })
})
