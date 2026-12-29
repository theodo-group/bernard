import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { factoryConfigSchema } from '#contracts/config.ts'
import { PipelineSchema } from '#contracts/pipeline/pipeline.ts'
import { definePrompt } from '#contracts/prompt/prompt.ts'
import { agentStep } from './agent.ts'

const ConfigSchema = factoryConfigSchema({
  'claude-code': ['.claude/**'],
  pi: ['.pi/**'],
  copilot: ['.github/agents/**', '.github/skills/**'],
})

describe('the delivery graphs of a pipeline', () => {
  describe('ticket graph', () => {
    const graph = (ticket: Record<string, unknown>) =>
      ConfigSchema.safeParse({
        harness: 'pi',
        project: { name: 'Acme' },
        adapters: { forge: { type: 'github' } },
        pipelines: { main: { delivery: { graphs: { ticket } } } },
      })
    const problems = (ticket: Record<string, unknown>) =>
      graph(ticket).error?.issues.map((issue) => `${issue.path.slice(5).join('.')}: ${issue.message}`) ?? []
    const steps = {
      implement: agentStep({ onPass: 'report' }),
      report: agentStep({ onPass: 'DONE', onFail: 'implement' }),
    }

    it('accepts a graph whose steps share a prompt', () => {
      expect(problems({ steps: { ...steps, fix: agentStep({ onPass: 'report' }) } })).toEqual([
        'steps.fix: "fix" is unreachable from start',
      ])
      expect(
        problems({
          steps: {
            ...steps,
            report: agentStep({ onPass: 'DONE', onFail: 'fix' }),
            fix: agentStep({ onPass: 'report' }),
          },
        }),
      ).toEqual([])
    })

    it('rejects an edge to a step that does not exist', () => {
      expect(
        problems({
          steps: { ...steps, report: agentStep({ onPass: 'DONE', onFail: { 'row-count': 'fix' } }) },
        }),
      ).toEqual(['steps.report.onFail.row-count: "fix" is not a step'])
    })

    it('allows BLOCK only in onExhausted, and refuses DONE in onFail', () => {
      expect(problems({ steps: { ...steps, report: agentStep({ onPass: 'BLOCK' }) } })).toContain(
        'steps.report.onPass: "BLOCK" is not a step',
      )
      expect(problems({ steps: { ...steps, report: agentStep({ onPass: 'DONE', onFail: 'DONE' }) } })).toContain(
        'steps.report.onFail: "DONE" is not a step',
      )
    })

    it('refuses a report step that reaches DONE when it runs out of tries', () => {
      expect(problems({ steps: { ...steps, report: agentStep({ onPass: 'DONE', onExhausted: 'DONE' }) } })).toEqual([
        'steps.report.onPass: "report" must reach DONE only through onPass: a report that fails or runs out of tries leaves no report for the tickets that depend on it',
      ])
    })

    it('rejects a start that is missing or a gate', () => {
      expect(problems({ start: 'design', steps })).toEqual(['start: "design" is not a step'])
      expect(
        problems({
          start: 'review',
          steps: { ...steps, review: { gate: true, onPass: 'implement', onChanges: 'implement' } },
        }),
      ).toEqual(['start: the graph cannot start at a gate'])
    })

    it('rejects a cycle made only of onPass edges', () => {
      expect(problems({ steps: { ...steps, report: agentStep({ onPass: 'implement' }) } })).toEqual([
        'steps.implement: "implement" never reaches DONE: its onPass edges loop',
        'steps.report: "report" never reaches DONE: its onPass edges loop',
      ])
    })

    it('rejects a step unreachable from start', () => {
      expect(problems({ steps: { ...steps, orphan: agentStep({ onPass: 'report' }) } })).toEqual([
        'steps.orphan: "orphan" is unreachable from start',
      ])
    })

    it('rejects failure settings on a gate, and reserved words as step names', () => {
      const gate = { gate: true, onPass: 'DONE', onChanges: 'implement', maxFailures: 1 }
      expect(graph({ steps: { ...steps, report: agentStep({ onPass: 'review' }), review: gate } }).success).toBe(false)
      expect(graph({ steps: { ...steps, DONE: agentStep({ onPass: 'implement' }) } }).success).toBe(false)
    })
  })
})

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
  const parse = (delivery: Record<string, unknown>) => PipelineSchema.safeParse({ delivery })
  const problems = (delivery: Record<string, unknown>) =>
    parse(delivery).error?.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`) ?? []

  it('reports DONE wired to an exit that onFail reaches', () => {
    const segment = {
      ...review,
      exits: ['reviewed', 'retry'],
      steps: { 'code-review': agentStep({ onPass: 'reviewed', onFail: 'retry', onExhausted: 'reviewed' }) },
    }
    const steps = { ...api.steps, review: { segment: 'review', exits: { reviewed: 'report', retry: 'DONE' } } }
    expect(problems({ segments: { review: segment }, graphs: { api: { ...api, steps } } })).toEqual([
      'delivery.graphs.api.steps.review.exits.retry: "DONE" cannot be the target of onFail of "code-review": it leaves by exit "retry"',
    ])
  })

  it('refuses a graph with two report steps, through two calls of one segment', () => {
    const wrapUp = { start: 'report', exits: ['done'], steps: { report: agentStep({ onPass: 'done' }) } }
    const steps = {
      implement: agentStep({ onPass: 'short', onFail: { long: 'long' } }),
      short: { segment: 'wrap-up', exits: { done: 'DONE' } },
      long: { segment: 'wrap-up', exits: { done: 'DONE' } },
    }
    expect(problems({ segments: { 'wrap-up': wrapUp }, graphs: { ticket: { start: 'implement', steps } } })).toEqual([
      'delivery.graphs.ticket.steps.long.exits: "long" is a second report: a ticket graph has one report step, which the tickets that depend on it read',
    ])
  })

  it('reports an unknown segment', () => {
    expect(problems({ graphs: { api } })).toEqual([
      'delivery.graphs.api.steps.review.segment: "review" is not a segment',
    ])
  })

  it('reports DONE wired to an exit that a gate onChanges reaches', () => {
    const segment = {
      ...review,
      exits: ['reviewed', 'changes'],
      steps: {
        'code-review': agentStep({ onPass: 'approve' }),
        approve: { gate: true, onPass: 'reviewed', onChanges: 'changes' },
      },
    }
    const steps = { ...api.steps, review: { segment: 'review', exits: { reviewed: 'report', changes: 'DONE' } } }
    expect(problems({ segments: { review: segment }, graphs: { api: { ...api, steps } } })).toEqual([
      'delivery.graphs.api.steps.review.exits.changes: "DONE" cannot be the target of onChanges of "approve": it leaves by exit "changes"',
    ])
  })

  it('reports an unwired exit and an exit the segment does not have', () => {
    const call = (exits: Record<string, string>) => ({
      graphs: { api: { ...api, steps: { ...api.steps, review: { segment: 'review', exits } } } },
    })
    expect(problems({ segments: { review }, ...call({}) })).toEqual([
      'delivery.graphs.api.steps.review.exits: exit "reviewed" of segment "review" is not wired',
    ])
    expect(problems({ segments: { review }, ...call({ reviewed: 'report', other: 'DONE' }) })).toEqual([
      'delivery.graphs.api.steps.review.exits: "other" is not an exit of segment "review"',
    ])
  })

  describe('the params of a call', () => {
    const called = (prompt: unknown, params: object) =>
      problems({
        segments: {
          review: {
            ...review,
            steps: {
              'code-review': agentStep({ prompt, takes: ['tone'], onPass: 'reviewed', onExhausted: 'reviewed' }),
            },
          },
        },
        graphs: {
          api: {
            ...api,
            steps: { ...api.steps, review: { segment: 'review', params, exits: { reviewed: 'report' } } },
          },
        },
      })
    const judge = definePrompt(z.strictObject({ tone: z.enum(['kind']).optional() }), () => 'Judge.')

    it('reports a value the prompt of a step that takes the param refuses', () => {
      expect(called(judge(), { tone: 'harsh' })).toEqual([
        'delivery.graphs.api.steps.review.params: the prompt of "code-review" refuses the params of the call: ✖ Invalid input: expected "kind"\n  → at tone',
      ])
    })

    it.each([
      { which: 'no step takes', prompt: judge(), params: { mood: 'kind' } },
      {
        which: 'the prompt of the step does not know',
        prompt: definePrompt(z.strictObject({}), () => 'Judge.')(),
        params: { tone: 'kind' },
      },
      { which: 'free text cannot read', prompt: 'Review it.', params: { tone: 'kind' } },
    ])('allows a param $which', ({ prompt, params }) => {
      expect(called(prompt, params)).toEqual([])
    })
  })

  it('refuses a step of a graph that takes params, which no call gives it', () => {
    const steps = { ...api.steps, report: agentStep({ onPass: 'DONE', takes: ['tone'] }) }
    expect(problems({ segments: { review }, graphs: { api: { ...api, steps } } })).toEqual([
      'delivery.graphs.api.steps.report: Unrecognized key: "takes"',
    ])
  })

  it('reports an exit wired to an unknown step', () => {
    const steps = { ...api.steps, review: { segment: 'review', exits: { reviewed: 'nowhere' } } }
    expect(problems({ segments: { review }, graphs: { api: { ...api, steps } } })).toEqual([
      'delivery.graphs.api.steps.review.exits.reviewed: "nowhere" is not a step',
    ])
  })

  it('reports BLOCK wired to an exit that an edge other than onExhausted reaches', () => {
    const steps = { ...api.steps, review: { segment: 'review', exits: { reviewed: 'BLOCK' } } }
    expect(problems({ segments: { review }, graphs: { api: { ...api, steps } } })).toEqual([
      'delivery.graphs.api.steps.review.exits.reviewed: "BLOCK" cannot be the target of onPass of "code-review": it leaves by exit "reviewed"',
    ])
  })

  it('reports DONE inside a segment', () => {
    const steps = {
      ...review.steps,
      'apply-review': agentStep({ onPass: 'report' }),
      report: agentStep({ onPass: 'DONE' }),
    }
    expect(problems({ segments: { review: { ...review, steps } }, graphs: { api } })).toEqual([
      'delivery.segments.review.steps.report.onPass: a segment leaves by an exit, not by DONE',
      'delivery.graphs.api.steps.report.onPass: "report" is a second report: a ticket graph has one report step, which the tickets that depend on it read',
    ])
  })

  it('reports an exit named like a step', () => {
    expect(problems({ segments: { review: { ...review, exits: ['apply-review'] } } })).toEqual([
      'delivery.segments.review.exits: exit "apply-review" has the name of a step',
    ])
  })

  it('reports a segment step unreachable from its start', () => {
    const segment = { ...review, steps: { ...review.steps, lonely: agentStep({ onPass: 'reviewed' }) } }
    expect(problems({ segments: { review: segment } })).toEqual([
      'delivery.segments.review.steps.lonely: "lonely" is unreachable from start',
    ])
  })

  it('reports a segment start that is not a step', () => {
    expect(problems({ segments: { review: { ...review, start: 'nowhere' } } })).toEqual([
      'delivery.segments.review.start: "nowhere" is not a step',
    ])
  })

  it('rejects a segment that starts at a gate', () => {
    const gate = { ...review, steps: { ...review.steps, 'code-review': { gate: true, onPass: 'reviewed' } } }
    expect(problems({ segments: { review: gate } })).toEqual([
      'delivery.segments.review.start: the segment cannot start at a gate',
    ])
  })

  it('reports an onPass loop inside a segment', () => {
    const segment = {
      ...review,
      steps: {
        'code-review': agentStep({ onPass: 'apply-review' }),
        'apply-review': agentStep({ onPass: 'code-review' }),
      },
    }
    expect(problems({ segments: { review: segment }, graphs: { api } })).toContain(
      'delivery.segments.review.steps.code-review: "code-review" never reaches DONE: its onPass edges loop',
    )
  })

  it('reports an onPass loop that runs through a segment', () => {
    const steps = {
      implement: agentStep({ onPass: 'review' }),
      review: { segment: 'review', exits: { reviewed: 'implement' } },
    }
    const found = problems({ segments: { review }, graphs: { api: { steps } } })
    expect(found).toContain(
      'delivery.graphs.api.steps.implement: "implement" never reaches DONE: its onPass edges loop',
    )
  })

  it('reports a call no edge reaches, at the call', () => {
    const steps = { ...api.steps, validate: agentStep({ onPass: 'report', onFail: 'implement' }) }
    expect(problems({ segments: { review }, graphs: { api: { ...api, steps } } })).toEqual([
      'delivery.graphs.api.steps.review: "review--code-review" is unreachable from start',
      'delivery.graphs.api.steps.review: "review--apply-review" is unreachable from start',
    ])
  })
})

describe('a parallel step in a ticket graph', () => {
  const lanes = ['validate', 'code-review']
  const steps = {
    implement: agentStep({ onPass: 'checks' }),
    checks: { parallel: lanes, onPass: 'report', onFail: 'implement' },
    report: agentStep({ onPass: 'DONE' }),
    validate: agentStep({}),
    'code-review': agentStep({}),
  }
  const segments = {
    review: { start: 'review', exits: ['reviewed'], steps: { review: agentStep({ onPass: 'reviewed' }) } },
  }
  const problems = (override: Record<string, unknown>, graph: Record<string, unknown> = {}) =>
    PipelineSchema.safeParse({
      delivery: { graphs: { ticket: { start: 'implement', steps: { ...steps, ...override }, ...graph } } },
    }).error?.issues.map((issue) => `${issue.path.slice(3).join('.')}: ${issue.message}`) ?? []

  it('accepts two lanes that take no route', () => {
    expect(problems({})).toEqual([])
  })

  it('accepts a command lane, a gate lane and a lane that is a call of a segment', () => {
    const parsed = PipelineSchema.safeParse({
      delivery: {
        segments,
        graphs: {
          ticket: {
            start: 'implement',
            steps: {
              implement: agentStep({ onPass: 'checks' }),
              checks: { parallel: ['lint', 'sign-off', 'audit'], onPass: 'report' },
              report: agentStep({ onPass: 'DONE' }),
              lint: { command: 'pnpm lint' },
              'sign-off': { gate: true, onPass: 'checks' },
              audit: { segment: 'review', exits: { reviewed: 'checks' } },
            },
          },
        },
      },
    })
    expect(parsed.error?.issues).toBeUndefined()
  })

  it('refuses a lane that is not a step', () => {
    expect(problems({ checks: { parallel: ['validate', 'lint'], onPass: 'report' } })).toEqual([
      'steps.checks.parallel.1: "lint" is not a step',
    ])
  })

  it.each([
    ['onPass', agentStep({ onPass: 'DONE' })],
    ['onFail', agentStep({ onFail: 'implement' })],
    ['onExhausted', agentStep({ onExhausted: 'DONE' })],
    ['maxFailures', agentStep({ maxFailures: 1 })],
  ])('refuses a lane with an %s', (field, route) => {
    expect(problems({ validate: route })).toEqual([
      `steps.validate.${field}: "validate" is a lane: it takes no ${field}, its parallel step routes`,
    ])
  })

  it('refuses a gate lane whose onPass leads past its parallel step', () => {
    expect(problems({ validate: { gate: true, onPass: 'implement' } })).toEqual([
      'steps.validate.onPass: "validate" is a lane: its onPass leads only to "checks", not to "implement"',
    ])
  })

  it('accepts a gate lane whose onPass leads back to its parallel step', () => {
    expect(problems({ validate: { gate: true, onPass: 'checks' } })).toEqual([])
  })

  it('refuses a gate lane with onChanges', () => {
    expect(problems({ validate: { gate: true, onPass: 'DONE', onChanges: 'implement' } })).toEqual([
      'steps.validate.onChanges: "validate" is a lane: it takes no onChanges, its parallel step routes',
    ])
  })

  it('refuses a lane with two owners', () => {
    expect(
      problems({
        implement: agentStep({ onPass: 'checks' }),
        checks: { parallel: lanes, onPass: 'more' },
        more: { parallel: ['code-review', 'extra'], onPass: 'DONE' },
        extra: agentStep({}),
      }),
    ).toEqual(['steps.more.parallel.0: "code-review" is a lane of "checks" and "more": a lane has one parallel step'])
  })

  it('refuses a step whose onFail routes to a lane', () => {
    expect(problems({ implement: agentStep({ onPass: 'checks', onFail: 'validate' }) })).toEqual([
      'steps.implement.onFail: "validate" is a lane: nothing routes to it, onFail of "implement" does',
    ])
  })

  it('refuses a step whose onPass routes to a lane', () => {
    expect(problems({ implement: agentStep({ onPass: 'validate' }) })).toEqual([
      'steps.implement.onPass: "validate" is a lane: nothing routes to it, onPass of "implement" does',
    ])
  })

  it('refuses a gate whose onChanges routes to a lane', () => {
    expect(problems({ approve: { gate: true, onPass: 'DONE', onChanges: 'validate' } })).toEqual([
      'steps.approve.onChanges: "validate" is a lane: nothing routes to it, onChanges of "approve" does',
    ])
  })

  it('refuses a segment call whose exit routes to a lane', () => {
    expect(
      PipelineSchema.safeParse({
        delivery: {
          segments,
          graphs: {
            ticket: {
              start: 'implement',
              steps: {
                ...steps,
                implement: agentStep({ onPass: 'audit' }),
                audit: { segment: 'review', exits: { reviewed: 'validate' } },
                checks: { parallel: lanes, onPass: 'report' },
              },
            },
          },
        },
      }).error?.issues.map((issue) => `${issue.path.slice(3).join('.')}: ${issue.message}`),
    ).toEqual([
      'steps.audit.exits.reviewed: "validate" is a lane: nothing routes to it, exits.reviewed of "audit" does',
    ])
  })

  it('refuses a parallel step that routes to its own lane', () => {
    expect(problems({ checks: { parallel: lanes, onPass: 'report', onFail: 'validate' } })).toEqual([
      'steps.checks.onFail: "validate" is a lane: nothing routes to it, onFail of "checks" does',
    ])
  })

  it('refuses a graph that starts at a lane', () => {
    expect(problems({}, { start: 'validate' })).toEqual(['start: "validate" is a lane: the graph cannot start at it'])
  })

  it('refuses an onFail key that is not a lane', () => {
    expect(problems({ checks: { parallel: lanes, onPass: 'report', onFail: { lint: 'implement' } } })).toEqual([
      'steps.checks.onFail.lint: "lint" is not a lane of "checks"',
    ])
  })

  it('accepts an onFail map keyed by lane, with a default', () => {
    expect(
      problems({
        checks: { parallel: lanes, onPass: 'report', onFail: { validate: 'implement', default: 'implement' } },
      }),
    ).toEqual([])
  })

  it('refuses a lane that is its own parallel step', () => {
    expect(problems({ checks: { parallel: ['checks', 'validate'], onPass: 'report' } })).toEqual([
      'steps.checks.parallel.0: "checks" cannot be a lane of itself',
      'steps.implement.onPass: "checks" is a lane: nothing routes to it, onPass of "implement" does',
    ])
  })

  it('refuses a nested parallel step', () => {
    expect(
      problems({
        checks: { parallel: ['validate', 'inner'], onPass: 'report' },
        inner: { parallel: ['code-review', 'extra'], onPass: 'DONE' },
        extra: agentStep({}),
      }),
    ).toEqual(['steps.checks.parallel.1: "inner" is a parallel step: a lane cannot be one'])
  })

  it('refuses a step that is not a lane and has no onPass', () => {
    expect(problems({ implement: agentStep({}) })).toEqual([
      'steps.implement.onPass: "implement" needs an onPass: only a lane takes none',
    ])
  })

  it('accepts a segment call lane with an exit to BLOCK', () => {
    const segments = {
      review: { start: 'review', exits: ['reviewed', 'failed'], steps: { review: agentStep({ onPass: 'reviewed' }) } },
    }
    const parsed = PipelineSchema.safeParse({
      delivery: {
        segments,
        graphs: {
          ticket: {
            start: 'implement',
            steps: {
              implement: agentStep({ onPass: 'checks' }),
              checks: { parallel: ['audit', 'validate'], onPass: 'report' },
              audit: { segment: 'review', exits: { reviewed: 'checks', failed: 'BLOCK' } },
              report: agentStep({ onPass: 'DONE' }),
              validate: agentStep({}),
            },
          },
        },
      },
    })
    expect(parsed.error?.issues).toBeUndefined()
  })

  it('refuses a segment step without onPass', () => {
    const segments = {
      review: {
        start: 'review',
        exits: ['reviewed'],
        steps: { review: agentStep({ onPass: 'reviewed' }), extra: agentStep({}) },
      },
    }
    expect(
      PipelineSchema.safeParse({
        delivery: {
          segments,
          graphs: { ticket: { steps: { review: { segment: 'review', exits: { reviewed: 'DONE' } } } } },
        },
      }).error?.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    ).toContain('delivery.segments.review.steps.extra.onPass: "extra" needs an onPass: only a lane takes none')
  })

  it('refuses a segment call lane that leaves outside its parallel step', () => {
    expect(
      PipelineSchema.safeParse({
        delivery: {
          segments,
          graphs: {
            ticket: {
              start: 'implement',
              steps: {
                implement: agentStep({ onPass: 'checks' }),
                checks: { parallel: ['validate', 'audit'], onPass: 'report' },
                validate: agentStep({}),
                audit: { segment: 'review', exits: { reviewed: 'implement' } },
              },
            },
          },
        },
      }).error?.issues.map((issue) => `${issue.path.slice(3).join('.')}: ${issue.message}`),
    ).toEqual([
      'steps.audit.exits.reviewed: "audit" is a lane: its exit "reviewed" leads to "implement", a lane leaves only by "checks"',
    ])
  })

  it('counts a lane as reached from its parallel step', () => {
    expect(problems({ orphan: agentStep({ onPass: 'DONE' }) })).toEqual([
      'steps.orphan: "orphan" is unreachable from start',
    ])
  })
})
