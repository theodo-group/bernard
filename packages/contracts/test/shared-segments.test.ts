import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { HandoffName } from '#contracts/ids.ts'
import { deliveryGraphs, PipelineSchema } from '#contracts/pipeline/pipeline.ts'
import { definePrompt } from '#contracts/prompt/prompt.ts'
import { agentStep, recorded } from './agent.ts'

describe('segments shared between ticket graphs', () => {
  const review = {
    start: 'code-review',
    exits: ['reviewed'],
    steps: {
      'code-review': agentStep({ onPass: 'reviewed', onFail: 'apply-review', onExhausted: 'reviewed' }),
      'apply-review': agentStep({ onPass: 'code-review' }),
    },
  }
  const api = {
    steps: {
      implement: agentStep({ onPass: 'validate' }),
      validate: agentStep({ onPass: 'review', onFail: 'implement' }),
      review: { segment: 'review', exits: { reviewed: 'report' } },
      report: agentStep({ onPass: 'DONE' }),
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
    expect(graph.steps['review--code-review']).toEqual(
      agentStep({
        handoff: HandoffName.parse('code-review'),
        onPass: 'report',
        onFail: 'review--apply-review',
        onExhausted: 'report',
      }),
    )
    expect(graph.steps['review--apply-review']).toMatchObject({ onPass: 'review--code-review' })
  })

  it('gives a step its own name as its handoff, and the graph budget', () => {
    const graph = expanded({
      segments: { review },
      graphs: { api: { ...api, maxFailures: 5 } },
    })
    expect(graph.steps['review--apply-review']).toEqual(
      agentStep({ handoff: HandoffName.parse('apply-review'), onPass: 'review--code-review', onExhausted: 'BLOCK' }),
    )
    expect(graph.maxFailures).toBe(5)
  })

  it('gives two calls of one segment separate steps', () => {
    const graph = expanded({
      segments: { review },
      graphs: {
        api: {
          steps: {
            implement: agentStep({ onPass: 'first' }),
            first: { segment: 'review', exits: { reviewed: 'second' } },
            second: { segment: 'review', exits: { reviewed: 'report' } },
            report: agentStep({ onPass: 'DONE' }),
          },
        },
      },
    })
    expect(Object.keys(graph.steps).sort()).toEqual([
      'first--apply-review',
      'first--code-review',
      'implement',
      'report',
      'second--apply-review',
      'second--code-review',
    ])
    expect(graph.steps['first--code-review']).toMatchObject({ onPass: 'second--code-review' })
    expect(graph.steps['second--code-review']).toMatchObject({ onPass: 'report' })
  })

  describe('a call with params', () => {
    const judge = definePrompt(
      z.strictObject({ tone: z.string().optional(), strict: z.boolean().optional() }),
      ({ tone, strict }) => `Judge: ${tone ?? 'plain'}, ${strict === true ? 'strict' : 'lenient'}.`,
    )
    const judged = {
      ...review,
      steps: {
        'code-review': { ...review.steps['code-review'], prompt: judge({ strict: true }), takes: ['tone'] },
        'apply-review': { ...review.steps['apply-review'], prompt: judge() },
      },
    }
    const delivery = {
      segments: { review: judged },
      graphs: {
        api: {
          start: 'first',
          steps: {
            first: { segment: 'review', params: { tone: 'kind' }, exits: { reviewed: 'second' } },
            second: { segment: 'review', exits: { reviewed: 'report' } },
            report: agentStep({ onPass: 'DONE' }),
          },
        },
      },
    }
    const expected = {
      'first--code-review': { prompt: { params: { strict: true, tone: 'kind' } } },
      'first--apply-review': { prompt: { params: {} } },
      'second--code-review': { prompt: { params: { strict: true } } },
    }

    it('adds them to the prompt of the steps that take them, for that call only', () => {
      const { steps } = expanded(delivery)
      expect(recorded(steps)).toMatchObject(expected)
      expect(recorded(steps)['first--apply-review']).toHaveProperty('prompt', { params: {} })
      expect(recorded(steps)['second--code-review']).toHaveProperty('prompt', { params: { strict: true } })
      expect(steps['first--code-review']).not.toHaveProperty('takes')
    })

    it.each([
      ['knows the param', judge()],
      ['refuses unknown params', definePrompt(z.strictObject({}), () => 'Judge.')()],
      ['drops unknown params', definePrompt(z.object({}), () => 'Judge.')()],
      ['is free text', 'Judge.'],
    ])(
      'expands to the same prompts from the record of the pipeline, as a resume does, when the prompt %s',
      (_case, prompt) => {
        const own = { ...judged, steps: { ...judged.steps, 'code-review': { ...judged.steps['code-review'], prompt } } }
        const live = { ...delivery, segments: { review: own } }
        const { steps } = expanded(recorded(PipelineSchema.parse({ delivery: live }).delivery))
        expect(recorded(steps)).toEqual(recorded(expanded(live).steps))
      },
    )
  })

  it('wires an exit to BLOCK through onExhausted, and starts at a call', () => {
    const segments = {
      review: {
        ...review,
        exits: ['reviewed', 'abandoned'],
        steps: { ...review.steps, 'code-review': { ...review.steps['code-review'], onExhausted: 'abandoned' } },
      },
    }
    const call = { segment: 'review', exits: { reviewed: 'report', abandoned: 'BLOCK' } }
    const graph = expanded({
      segments,
      graphs: { api: { start: 'review', steps: { review: call, report: agentStep({ onPass: 'DONE' }) } } },
    })
    expect(graph.start).toBe('review--code-review')
    expect(graph.steps['review--code-review']).toMatchObject({ onPass: 'report', onExhausted: 'BLOCK' })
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
            report: agentStep({ onPass: 'DONE', onFail: { regression: 'review' } }),
          },
        },
      },
    })
    expect(graph.steps['review--approve']).toMatchObject({ onChanges: 'review--apply-review' })
    expect(graph.steps.report).toMatchObject({ onFail: { regression: 'review--code-review' } })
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
            steps: { check: { segment: 'check', exits: { ok: 'report' } }, report: agentStep({ onPass: 'DONE' }) },
          },
        },
      },
    })
    expect(parsed.success).toBe(true)
    const steps = parsed.data && deliveryGraphs(parsed.data.delivery).ticket?.steps
    expect(steps?.['check--lint']).toEqual({
      command: 'pnpm lint',
      onPass: 'report',
      onExhausted: 'BLOCK',
    })
  })
})

describe('a parallel step whose lane calls a segment', () => {
  const review = {
    start: 'code-review',
    exits: ['reviewed'],
    steps: {
      'code-review': agentStep({ onPass: 'reviewed', onFail: 'apply-review' }),
      'apply-review': agentStep({ onPass: 'code-review' }),
    },
  }
  const checks = {
    start: 'implement',
    steps: {
      implement: agentStep({ onPass: 'checks' }),
      checks: { parallel: ['validate', 'audit'], onPass: 'report', onFail: { audit: 'implement' } },
      validate: agentStep({}),
      audit: { segment: 'review', exits: { reviewed: 'checks' } },
      report: agentStep({ onPass: 'DONE' }),
    },
  }

  it('rewrites a lane that is a call to the call’s entry, in its parallel list and its onFail keys, and moves the routes of the parallel step', () => {
    const parsed = PipelineSchema.parse({ delivery: { segments: { review }, graphs: { checks } } })
    const graph = deliveryGraphs(parsed.delivery).checks
    expect(graph?.steps.checks).toEqual({
      parallel: ['validate', 'audit--code-review'],
      onPass: 'report',
      onFail: { 'audit--code-review': 'implement' },
      onExhausted: 'BLOCK',
    })
    expect(graph?.steps['audit--code-review']).toMatchObject({ onPass: 'checks', onFail: 'audit--apply-review' })
  })
})
