import { describe, expect, it } from 'vitest'
import { factoryConfigSchema, resolvePipeline, z } from '#contracts/config.ts'
import { deliveryGraphs } from '#contracts/pipeline/pipeline.ts'
import { agentStep } from './agent.ts'

const ConfigSchema = factoryConfigSchema({
  'claude-code': ['.claude/**'],
  pi: ['.pi/**'],
  copilot: ['.github/agents/**', '.github/skills/**'],
})

const parallelGraph = {
  start: 'checks',
  steps: {
    checks: { parallel: ['validate', 'review'], onPass: 'report' },
    report: agentStep({ onPass: 'DONE' }),
    validate: agentStep({}),
    review: agentStep({}),
  },
}

const linear = (steps: Record<string, Record<string, unknown>>) => {
  const ids = [...Object.keys(steps), 'tickets']
  return {
    start: ids[0],
    steps: Object.fromEntries(
      ids.map((id, index) => [id, { ...(steps[id] ?? agentStep({})), onPass: ids[index + 1] ?? 'DELIVER' }]),
    ),
  }
}

describe('the config', () => {
  describe('handoffs', () => {
    const naming = (handoff: string) => ({
      pipelines: { one: { upstream: linear({ spec: agentStep({ handoff }) }) } },
    })
    const problems = (handoffs: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
      ConfigSchema.safeParse({
        harness: 'pi',
        project: { name: 'Acme' },
        adapters: { forge: { type: 'github' } },
        handoffs,
        ...extra,
      }).error?.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`) ?? []

    it('accepts fields added to a core handoff, and a handoff of its own that a step names', () => {
      expect(
        problems(
          {
            validate: { performance: z.array(z.strictObject({ endpoint: z.string(), p95ms: z.number() })) },
            specification: { migrations: z.array(z.string().min(1)) },
          },
          {
            pipelines: {
              one: {
                upstream: linear({ spec: agentStep({ handoff: 'specification' }) }),
                delivery: {
                  graphs: {
                    ticket: {
                      start: 'report',
                      steps: { report: agentStep({ onPass: 'DONE', handoff: 'validate' }) },
                    },
                  },
                },
              },
            },
          },
        ),
      ).toEqual([])
    })

    it('accepts fields added to the handoff of a step of the core segments', () => {
      expect(problems({ optimise: { extra: z.string() } })).toEqual([])
    })

    it('refuses a handoff keyed on a command step, which hands off what its result.json holds', () => {
      expect(
        problems(
          { lint: { errors: z.number() } },
          {
            pipelines: {
              one: {
                delivery: {
                  graphs: {
                    ticket: {
                      start: 'lint',
                      steps: {
                        lint: { command: 'pnpm lint', onPass: 'report' },
                        report: agentStep({ onPass: 'DONE' }),
                      },
                    },
                  },
                },
              },
            },
          },
        ),
      ).toEqual([
        'handoffs.lint: "lint" is a command step: it hands off what its result.json holds, not a handoff of `handoffs`',
      ])
    })

    it('gives a step the handoff of its own name, the tickets step included', () => {
      expect(
        problems(
          { spec: { migrations: z.array(z.string()) }, tickets: { sizes: z.string() } },
          { pipelines: { one: { upstream: linear({ spec: agentStep({}) }) } } },
        ),
      ).toEqual([])
    })

    it('rejects a core field declared again, even unchanged', () => {
      expect(
        problems({ validate: { findings: z.array(z.unknown()), checks: z.unknown(), budget: z.number() } }),
      ).toEqual([
        'handoffs.validate.findings: the core’s handoff "validate" already has this field: an overlay adds fields, it cannot redeclare one',
        'handoffs.validate.checks: the core’s handoff "validate" already has this field: an overlay adds fields, it cannot redeclare one',
      ])
    })

    it('rejects a shape that does not export to JSON Schema', () => {
      expect(problems({ specification: { at: z.date() } }, naming('specification'))).toEqual([
        expect.stringMatching(/^handoffs\.specification: does not export to JSON Schema \(draft 7\): /),
      ])
    })

    it('rejects a handoff keyed on a parallel step, which has none', () => {
      expect(
        problems(
          { checks: { extra: z.string() } },
          { pipelines: { one: { delivery: { graphs: { ticket: parallelGraph } } } } },
        ),
      ).toEqual([
        'handoffs.checks: no step answers with the handoff "checks": give a step its name, or name it in a step\'s `handoff`',
      ])
    })

    it('rejects a handoff that no step names', () => {
      expect(problems({ 'db-migration': { migrations: z.string() } })).toEqual([
        'handoffs.db-migration: no step answers with the handoff "db-migration": give a step its name, or name it in a step\'s `handoff`',
      ])
    })

    it('rejects a step that names a handoff neither the core nor the config declares', () => {
      expect(problems({}, naming('specification'))).toEqual([
        'pipelines.one.upstream.steps.spec.handoff: "specification" is not a handoff: the handoffs are "implement", "validate", "code-review", "apply-review", "optimise", "hygiene", "prepare", "describe", "ci-fix", "report"',
      ])
    })

    it('rejects a handoff named by a segment’s step under the segment', () => {
      expect(
        problems(
          {},
          {
            segments: {
              review: {
                start: 'review',
                exits: ['done'],
                steps: { review: agentStep({ onPass: 'done', handoff: 'verdict' }) },
              },
            },
          },
        ),
      ).toEqual([
        'segments.review.steps.review.handoff: "verdict" is not a handoff: the handoffs are "implement", "validate", "code-review", "apply-review", "optimise", "hygiene", "prepare", "describe", "ci-fix", "report"',
      ])
    })

    it('rejects a handoff on an interactive step, which runs in the human’s harness', () => {
      expect(
        problems(
          {},
          {
            pipelines: {
              one: {
                upstream: linear({
                  plan: {
                    interactive: true,
                    prompt: 'Plan the feature.',
                    description: 'Plans the feature.',
                    handoff: 'validate',
                  },
                }),
              },
            },
            skills: { plan: { description: 'Plans the feature.', prompt: 'Plan the feature.' } },
          },
        ),
      ).toEqual([
        "pipelines.one.upstream.steps.plan.handoff: an interactive step runs in the human's own harness: it hands off nothing to check",
      ])
    })

    it('rejects a name that is not kebab-case', () => {
      expect(problems({ Review: { verdict: z.string() } })).toContain(
        'handoffs.Review: "Review" is not a handoff name: it is kebab-case',
      )
    })

    it('rejects a value that is not a Zod schema', () => {
      expect(problems({ specification: { migrations: 'string[]' } }, naming('specification'))).toEqual([
        'handoffs.specification.migrations: a Zod schema, built with the z of @theodo/bernard/config',
      ])
    })
  })

  describe('named pipelines', () => {
    const base = { harness: 'pi', project: { name: 'Acme' }, adapters: { forge: { type: 'github' } } }
    const parse = (extra: Record<string, unknown>) => ConfigSchema.safeParse({ ...base, ...extra })
    const review = { start: 'review', exits: ['done'], steps: { review: agentStep({ onPass: 'done' }) } }
    const calling = (exits: Record<string, string>) => ({
      delivery: {
        graphs: {
          ticket: {
            start: 'check',
            steps: {
              check: {
                segment: 'review',
                exits: Object.fromEntries(
                  Object.entries(exits).map(([exit, to]) => [exit, to === 'DONE' ? 'report' : to]),
                ),
              },
              report: agentStep({ onPass: 'DONE' }),
            },
          },
        },
      },
    })
    const messages = (extra: Record<string, unknown>) =>
      parse(extra).error?.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`) ?? []

    it('lets two pipelines call one top-level segment', () => {
      const parsed = parse({
        segments: { review },
        pipelines: { one: calling({ done: 'DONE' }), two: calling({ done: 'DONE' }) },
      })
      expect(parsed.error).toBeUndefined()
      const config = parsed.data
      for (const name of ['one', 'two']) {
        const resolved = config && resolvePipeline(config, name)
        const pipeline = resolved && 'pipeline' in resolved ? resolved.pipeline : undefined
        expect(
          Object.keys(deliveryGraphs(pipeline?.delivery ?? { segments: {}, graphs: {} }).ticket?.steps ?? {}),
        ).toEqual(['check--review', 'report'])
      }
    })

    it('reports a bad graph under its own pipeline, and not the first one', () => {
      expect(
        messages({
          segments: { review },
          pipelines: { one: calling({ done: 'DONE' }), two: calling({ done: 'nowhere' }) },
        }),
      ).toEqual(['pipelines.two.delivery.graphs.ticket.steps.check.exits.done: "nowhere" is not a step'])
    })

    it('loads a pipeline whose upstream ends the feature through a call of a top-level segment', () => {
      const upstream = {
        start: 'audit',
        steps: {
          audit: { segment: 'review', exits: { done: 'wrap' } },
          wrap: { segment: 'ready-for-review', exits: { ready: 'DONE' } },
        },
      }
      expect(messages({ segments: { review }, pipelines: { audit: { upstream } } })).toEqual([])
    })

    it('refuses a pipeline whose upstream has no tickets step and no step reaching DONE, under its own name', () => {
      const upstream = { start: 'audit', steps: { audit: { segment: 'review', exits: { done: 'BLOCK' } } } }
      expect(messages({ segments: { review }, pipelines: { audit: { upstream } } })).toContain(
        'pipelines.audit.upstream.steps: an upstream with no "tickets" step must end the feature: a step reaches DONE',
      )
    })

    it('reports a call of a segment the config does not declare', () => {
      expect(messages({ pipelines: { one: calling({ done: 'DONE' }) } })).toEqual([
        'pipelines.one.delivery.graphs.ticket.steps.check.segment: "review" is not a segment',
      ])
    })

    it('keys scopes on the expanded id of a segment call, and on the tickets step', () => {
      const scope = { write: ['src/**'] }
      expect(
        messages({
          segments: { review },
          pipelines: { one: { scopes: { 'check--review': scope, tickets: scope }, ...calling({ done: 'DONE' }) } },
        }),
      ).toEqual([])
      expect(
        messages({
          segments: { review },
          pipelines: { one: { scopes: { review: scope }, ...calling({ done: 'DONE' }) } },
        }),
      ).toEqual([
        'pipelines.one.scopes.review: "review" is not a step of this pipeline: the steps are "tickets", "sync--pull", "sync--prepare", "ready-for-review--describe", "ready-for-review--publish", "ready-for-review--ci-fix", "check--review", "report"',
      ])
    })

    it('refuses a scope declared for a parallel step', () => {
      expect(
        messages({
          pipelines: {
            one: { scopes: { checks: { write: ['src/**'] } }, delivery: { graphs: { ticket: parallelGraph } } },
          },
        }),
      ).toEqual([
        'pipelines.one.scopes.checks: "checks" is not a step of this pipeline: the steps are "tickets", "sync--pull", "sync--prepare", "ready-for-review--describe", "ready-for-review--publish", "ready-for-review--ci-fix", "report", "validate", "review"',
      ])
    })

    it('refuses a scope key that is not a step id', () => {
      expect(messages({ pipelines: { one: { scopes: { Review: { write: ['src/**'] } } } } })).toEqual([
        'pipelines.one.scopes.Review: Invalid key in record',
      ])
    })

    it('refuses a scope under the pipeline that has no such step, and accepts it under the other', () => {
      expect(
        messages({
          pipelines: {
            one: { scopes: { fix: { write: ['src/**'] } }, upstream: linear({ fix: agentStep({}) }) },
            two: { scopes: { fix: { write: ['src/**'] } } },
          },
        }),
      ).toEqual([expect.stringMatching(/^pipelines\.two\.scopes\.fix: "fix" is not a step of this pipeline: /)])
    })

    it('leaves a pipeline with a broken graph to its own message, and its scopes unchecked', () => {
      const broken = {
        delivery: { graphs: { ticket: { start: 'check', steps: { check: agentStep({ onPass: 'nowhere' }) } } } },
      }
      expect(messages({ pipelines: { one: { ...broken, scopes: { other: { write: ['src/**'] } } } } })).toEqual([
        'pipelines.one.delivery.graphs.ticket.steps.check.onPass: "nowhere" is not a step',
      ])
    })
  })
})
