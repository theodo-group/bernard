import { describe, expect, it } from 'vitest'
import { factoryConfigSchema } from '#contracts/config.ts'
import { agentStep } from '#contracts-test/agent.ts'
import {
  DEFAULT_UPSTREAM,
  deliversTickets,
  PipelineDefinitionSchema,
  PipelineSchema,
  pipelineProblems,
} from './pipeline.ts'

const ConfigSchema = factoryConfigSchema({
  'claude-code': ['.claude/**'],
  pi: ['.pi/**'],
  copilot: ['.github/agents/**', '.github/skills/**'],
})

describe('the delivery graphs of a pipeline', () => {
  describe('ticket graphs', () => {
    const steps = { implement: agentStep({ onPass: 'report' }), report: agentStep({ onPass: 'DONE' }) }
    const parse = (delivery: Record<string, unknown>) =>
      ConfigSchema.safeParse({
        harness: 'pi',
        project: { name: 'Acme' },
        adapters: { forge: { type: 'github' } },
        pipelines: { main: { delivery } },
      })

    it('defaults to the core graph, named ticket', () => {
      const parsed = parse({})
      expect(Object.keys(parsed.data?.pipelines.main?.delivery.graphs ?? {})).toEqual(['ticket'])
      expect(parsed.data?.pipelines.main?.delivery.graphs.ticket?.start).toBe('implement')
    })

    it('opens a ticket’s pull request to the feature branch by default, and takes per-ticket with its graphs', () => {
      expect(parse({}).data?.pipelines.main?.delivery.pullRequests).toBe('per-feature')
      expect(
        parse({ pullRequests: 'per-ticket', graphs: { spike: { steps } } }).data?.pipelines.main?.delivery,
      ).toMatchObject({ pullRequests: 'per-ticket', graphs: { spike: { start: 'implement' } } })
    })

    it('rejects a pull request mode other than per-feature or per-ticket', () => {
      expect(parse({ pullRequests: 'per-repo' }).success).toBe(false)
    })

    it('rejects a delivery without graphs', () => {
      expect(parse({ graphs: {} }).error?.issues.map((issue) => issue.message)).toEqual(['declare at least one graph'])
    })

    it('checks every graph', () => {
      const parsed = parse({
        graphs: {
          backend: {
            description: 'backend tickets',
            steps,
            maxFailures: 3,
          },
          frontend: {
            description: 'frontend tickets',
            start: 'design',
            steps,
          },
        },
      })
      expect(parsed.error?.issues.map((issue) => `${issue.path.slice(4).join('.')}: ${issue.message}`)).toEqual([
        'frontend.start: "design" is not a step',
      ])
    })

    it('fails the load naming the graph that lacks a description when there are several', () => {
      const parsed = parse({ graphs: { backend: { description: 'server code', steps }, frontend: { steps } } })
      expect(parsed.error?.issues.map((issue) => `${issue.path.slice(4).join('.')}: ${issue.message}`)).toEqual([
        'frontend.description: the graph "frontend" needs a description: with several graphs, the tickets step routes on it',
      ])
    })

    it('loads one graph without a description', () => {
      expect(parse({ graphs: { backend: { steps } } }).success).toBe(true)
    })

    it('refuses an empty description', () => {
      const parsed = parse({
        graphs: {
          backend: { description: '', steps },
        },
      })
      expect(parsed.error?.issues.map((issue) => issue.path.slice(4).join('.'))).toEqual(['backend.description'])
    })

    it('parses a recorded pipeline whose graphs have no description', () => {
      expect(
        PipelineSchema.safeParse({ delivery: { graphs: { backend: { steps }, frontend: { steps } } } }).success,
      ).toBe(true)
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

  it('parses a pool of segments, the core\u2019s endings by default', () => {
    expect(Object.keys(PipelineSchema.parse({}).delivery.segments)).toEqual(['merge', 'ready-for-review', 'sync'])
    expect(parse({ segments: { review }, graphs: { api } }).success).toBe(true)
  })

  it('refuses a failure class that is not kebab-case, as the session is told it', () => {
    const step = (onFail: Record<string, string>) =>
      parse({
        graphs: {
          api: { steps: { implement: agentStep({ onPass: 'report', onFail }), report: agentStep({ onPass: 'DONE' }) } },
        },
      }).success
    expect(step({ 'ci-red': 'implement' })).toBe(true)
    expect(step({ 'ci`red': 'implement' })).toBe(false)
  })

  it('requires at least one exit, kebab-case and unique', () => {
    const segments = (exits: string[]) => parse({ segments: { review: { ...review, exits } }, graphs: { api } })
    expect(segments([]).error?.issues.map((i) => i.path.join('.'))).toContain('delivery.segments.review.exits')
    expect(segments(['Reviewed']).error?.issues.map((i) => i.path.join('.'))).toContain(
      'delivery.segments.review.exits.0',
    )
    expect(segments(['reviewed', 'reviewed']).error?.issues.map((i) => i.message)).toContain('exits must be unique')
  })

  it('accepts no other field on a call', () => {
    const steps = { ...api.steps, review: { segment: 'review', exits: { reviewed: 'report' }, onPass: 'DONE' } }
    expect(parse({ segments: { review }, graphs: { api: { ...api, steps } } }).success).toBe(false)
  })
})

describe('whether a pipeline delivers tickets', () => {
  const audit = {
    start: 'audit',
    steps: {
      audit: agentStep({ onPass: 'audit-review' }),
      'audit-review': { gate: true, onPass: 'report', onChanges: 'audit' },
      report: agentStep({ onPass: 'DONE' }),
    },
  }

  it('is true for the default upstream, the tickets step alone', () => {
    expect(Object.keys(PipelineSchema.parse({}).upstream.steps)).toEqual(['tickets'])
    expect(deliversTickets(PipelineSchema.parse({}))).toBe(true)
  })

  it('is true for an upstream with a tickets step that also ends the feature elsewhere', () => {
    const upstream = {
      start: 'report',
      steps: { report: agentStep({ onPass: 'tickets', onExhausted: 'DONE' }), ...DEFAULT_UPSTREAM.steps },
    }
    expect(deliversTickets(PipelineSchema.parse({ upstream }))).toBe(true)
  })

  it('is false for an upstream with no tickets step, which ends the feature', () => {
    expect(deliversTickets(PipelineSchema.parse({ upstream: audit }))).toBe(false)
  })

  it('leaves a declared downstream unrefused when the upstream has no tickets step', () => {
    const downstream = { start: 'land', steps: { land: { segment: 'merge', exits: { merged: 'DONE' } } } }
    const parsed = PipelineSchema.safeParse({ upstream: audit, downstream })
    expect(parsed.error).toBeUndefined()
    expect(parsed.data?.downstream.start).toBe('land')
  })
})

describe('whether a pipeline needs a feature from the caller', () => {
  it('requires a feature when the definition leaves it out', () => {
    expect(PipelineDefinitionSchema.parse({}).feature).toBe('required')
  })

  it('takes a pipeline that generates its feature', () => {
    expect(PipelineDefinitionSchema.parse({ feature: 'generated' }).feature).toBe('generated')
  })

  it('refuses a feature mode other than required or generated', () => {
    expect(PipelineDefinitionSchema.safeParse({ feature: 'other' }).error?.issues.map((issue) => issue.path)).toEqual([
      ['feature'],
    ])
  })
})

describe('the model tier of a step', () => {
  it('sets no model on a step of the core default pipeline', () => {
    const { upstream, delivery } = PipelineSchema.parse({})
    const steps = [
      ...Object.values(upstream.steps),
      ...Object.values(delivery.graphs).flatMap((graph) => Object.values(graph.steps)),
    ]
    expect(steps.filter((step) => 'model' in step)).toEqual([])
  })
})

describe('the problems of a pipeline definition', () => {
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
  const definition = (
    scopes: Record<string, { write: string[] }>,
    graphs: Record<string, unknown> = { ticket: graph },
  ) => PipelineDefinitionSchema.parse({ scopes, delivery: { graphs } })

  it('has none for lanes whose write scopes do not overlap', () => {
    const scopes = { validate: { write: ['src/a/**'] }, 'code-review': { write: ['src/b/**'] } }
    expect(pipelineProblems(definition(scopes), {})).toEqual([])
  })

  it('names the lanes whose write scopes overlap, under delivery', () => {
    const scopes = { validate: { write: ['src/**'] }, 'code-review': { write: ['src/a/**'] } }
    expect(pipelineProblems(definition(scopes), {})).toEqual([
      {
        message: 'the write scopes of the lanes "validate" and "code-review" overlap: "src/**" and "src/a/**"',
        path: ['delivery', 'graphs', 'ticket', 'steps', 'checks', 'parallel'],
      },
    ])
  })

  it('reports the graph problems alone when a graph is wrong', () => {
    const broken = { start: 'implement', steps: { implement: agentStep({ onPass: 'nowhere' }) } }
    const scopes = { validate: { write: ['src/**'] }, 'code-review': { write: ['src/a/**'] } }
    const problems = pipelineProblems(
      definition(scopes, {
        ticket: { ...graph, description: 'The usual path.' },
        broken: { ...broken, description: 'A broken one.' },
      }),
      {},
    )
    expect(problems).toEqual([
      { message: '"nowhere" is not a step', path: ['delivery', 'graphs', 'broken', 'steps', 'implement', 'onPass'] },
    ])
  })
})

describe('the fields a pipeline no longer takes', () => {
  const issues = (result: ReturnType<typeof PipelineSchema.safeParse>) =>
    result.error?.issues.map((issue) => ({ code: issue.code, path: issue.path.join('.') }))

  it('refuses a pipeline-level tickets command: the tickets step is declared upstream', () => {
    const result = PipelineSchema.safeParse({ tickets: { command: 'bernard optimise tickets' } })
    expect(issues(result)).toEqual([{ code: 'unrecognized_keys', path: '' }])
    expect(result.error?.issues[0]).toMatchObject({ keys: ['tickets'] })
  })

  it('refuses a pipeline-level tickets command in a config', () => {
    const result = ConfigSchema.safeParse({
      harness: 'pi',
      project: { name: 'Acme' },
      adapters: { forge: { type: 'github' } },
      pipelines: { main: { tickets: { script: 'split.sh' } } },
    })
    expect(result.error?.issues).toEqual([expect.objectContaining({ code: 'unrecognized_keys', keys: ['tickets'] })])
  })
})

describe('the ticket graphs of a per-ticket pipeline', () => {
  const PerTicket =
    'a "per-ticket" pipeline declares its ticket graphs: the default graph ends on "merge", which would land on the base branch with no human review'
  const PerTicketSteps =
    'a "per-ticket" graph declares its steps: the default steps end on "merge", which would land on the base branch with no human review'
  const reporting = {
    start: 'analyse',
    steps: { analyse: agentStep({ onPass: 'report' }), report: agentStep({ onPass: 'DONE' }) },
  }
  const issues = (result: { error?: { issues: { path: PropertyKey[]; message: string }[] } }) =>
    result.error?.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`) ?? []

  it.each([
    { title: 'a definition', parse: PipelineDefinitionSchema.safeParse.bind(PipelineDefinitionSchema) },
    { title: 'a pipeline', parse: PipelineSchema.safeParse.bind(PipelineSchema) },
  ])('are declared: $title with none is refused', ({ parse }) => {
    expect(issues(parse({ delivery: { pullRequests: 'per-ticket' } }))).toEqual([`delivery.graphs: ${PerTicket}`])
  })

  it.each([
    { title: 'a definition', parse: PipelineDefinitionSchema.safeParse.bind(PipelineDefinitionSchema) },
    { title: 'a pipeline', parse: PipelineSchema.safeParse.bind(PipelineSchema) },
  ])('are declared with their steps: $title with a graph that only tunes maxFailures is refused', ({ parse }) => {
    expect(issues(parse({ delivery: { pullRequests: 'per-ticket', graphs: { ticket: { maxFailures: 3 } } } }))).toEqual(
      [`delivery.graphs.ticket.steps: ${PerTicketSteps}`],
    )
  })

  it('keeps a graph without steps in a pipeline per feature', () => {
    const parsed = PipelineSchema.safeParse({ delivery: { graphs: { ticket: { maxFailures: 3 } } } })
    expect(issues(parsed)).toEqual([])
  })

  it.each([
    { title: 'a definition', parse: PipelineDefinitionSchema.safeParse.bind(PipelineDefinitionSchema) },
    { title: 'a pipeline', parse: PipelineSchema.safeParse.bind(PipelineSchema) },
  ])('load when $title declares them', ({ parse }) => {
    const parsed = parse({ delivery: { pullRequests: 'per-ticket', graphs: { spike: reporting } } })
    expect(issues(parsed)).toEqual([])
    expect(Object.keys(parsed.data?.delivery.graphs ?? {})).toEqual(['spike'])
  })

  it.each([
    { title: 'a definition', parse: PipelineDefinitionSchema.safeParse.bind(PipelineDefinitionSchema) },
    { title: 'a pipeline', parse: PipelineSchema.safeParse.bind(PipelineSchema) },
  ])('default to the core graph, which ends on merge, in $title per feature', ({ parse }) => {
    for (const delivery of [{}, { pullRequests: 'per-feature' }]) {
      const parsed = parse({ delivery })
      expect(issues(parsed)).toEqual([])
      expect(parsed.data?.delivery.graphs.ticket?.steps.merge).toEqual({ segment: 'merge', exits: { merged: 'DONE' } })
    }
  })
})
