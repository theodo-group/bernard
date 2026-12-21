import { describe, expect, it } from 'vitest'
import { agentStep } from '#contracts-test/agent.ts'
import { factoryConfigSchema } from './config.ts'

const ConfigSchema = factoryConfigSchema({
  'claude-code': ['.claude/**'],
  pi: ['.pi/**'],
  copilot: ['.github/agents/**', '.github/skills/**'],
})

describe('the model tier of a step', () => {
  const base = { project: { name: 'Acme' }, adapters: { forge: { type: 'github' } } } as const
  const steps = { report: agentStep({ onPass: 'DONE', model: 'deep' }) }
  const withModels = (harness: string, extra: object = {}) => ({
    ...base,
    harness,
    segments: {
      review: { start: 'check', exits: ['ok'], steps: { check: agentStep({ onPass: 'ok', model: 'deep' }) } },
    },
    pipelines: {
      main: {
        upstream: {
          start: 'analysis',
          steps: {
            analysis: agentStep({ onPass: 'spec', model: 'fast' }),
            spec: agentStep({ onPass: 'tickets', model: 'balanced' }),
            tickets: agentStep({ onPass: 'DELIVER' }),
          },
        },
        delivery: { graphs: { api: { start: 'report', steps } } },
      },
    },
    ...extra,
  })

  it('parses on a graph step, a segment step, an upstream step', () => {
    const config = ConfigSchema.parse(withModels('claude-code'))
    expect(config.pipelines.main?.delivery.graphs.api?.steps.report).toMatchObject({ model: 'deep' })
    expect(config.segments.review?.steps.check).toMatchObject({ model: 'deep' })
    expect(
      Object.values(config.pipelines.main?.upstream.steps ?? {}).map((step) =>
        'model' in step ? step.model : undefined,
      ),
    ).toEqual(['fast', 'balanced', undefined])
  })

  it.each(['copilot', 'pi'])('fails the load on %s when the tier is not mapped, at every step path', (harness) => {
    const result = ConfigSchema.safeParse(withModels(harness))
    const message = `"deep" has no model in models.${harness}`
    expect(result.error?.issues.map((issue) => [issue.path.join('.'), issue.message])).toEqual([
      ['segments.review.steps.check.model', message],
      ['pipelines.main.upstream.steps.analysis.model', `"fast" has no model in models.${harness}`],
      ['pipelines.main.upstream.steps.spec.model', `"balanced" has no model in models.${harness}`],
      ['pipelines.main.delivery.graphs.api.steps.report.model', message],
    ])
  })

  it('loads on copilot once its models map the tiers', () => {
    const models = { copilot: { fast: 'a', balanced: 'b', deep: 'c' } }
    expect(ConfigSchema.safeParse(withModels('copilot', { models })).success).toBe(true)
  })
})

describe('the effort of a step and of a tier', () => {
  const base = { project: { name: 'Acme' }, adapters: { forge: { type: 'github' } } } as const
  const withEffort = (harness: string, extra: object = {}) => ({
    ...base,
    harness,
    segments: {
      review: { start: 'check', exits: ['ok'], steps: { check: agentStep({ onPass: 'ok', effort: 'low' }) } },
    },
    pipelines: {
      main: {
        upstream: {
          start: 'analysis',
          steps: {
            analysis: agentStep({ onPass: 'tickets', effort: 'medium' }),
            tickets: agentStep({ onPass: 'DELIVER' }),
          },
        },
        delivery: {
          graphs: {
            api: { start: 'report', steps: { report: agentStep({ onPass: 'DONE', effort: 'high' }) } },
          },
        },
      },
    },
    ...extra,
  })
  const tiers = { claudeCode: { effort: { fast: 'low', deep: 'xhigh' } } }

  it('parses on every step path and in models.claudeCode.effort on Claude Code', () => {
    const config = ConfigSchema.parse(withEffort('claude-code', { models: tiers }))
    expect(config.segments.review?.steps.check).toMatchObject({ effort: 'low' })
    expect(config.pipelines.main?.upstream.steps.analysis).toMatchObject({ effort: 'medium' })
    expect(config.pipelines.main?.delivery.graphs.api?.steps.report).toMatchObject({ effort: 'high' })
    expect(config.models.claudeCode?.effort).toEqual({ fast: 'low', deep: 'xhigh' })
  })

  it.each(['copilot', 'pi'])('fails the load on %s at every step path', (harness) => {
    const models = { copilot: { fast: 'a', balanced: 'b', deep: 'c' }, pi: { fast: 'a', balanced: 'b', deep: 'c' } }
    const result = ConfigSchema.safeParse(withEffort(harness, { models }))
    expect(result.error?.issues.map((issue) => [issue.path.join('.'), issue.message])).toEqual([
      ['segments.review.steps.check.effort', '"effort" is set on Claude Code only'],
      ['pipelines.main.upstream.steps.analysis.effort', '"effort" is set on Claude Code only'],
      ['pipelines.main.delivery.graphs.api.steps.report.effort', '"effort" is set on Claude Code only'],
    ])
  })

  it.each(['copilot', 'pi'])('fails the load on %s when models.claudeCode sets an effort', (harness) => {
    const result = ConfigSchema.safeParse({ ...base, harness, models: tiers })
    expect(result.error?.issues.map((issue) => [issue.path.join('.'), issue.message])).toEqual([
      ['models.claudeCode.effort', '"effort" is set on Claude Code only'],
    ])
  })

  it.each(['copilot', 'pi'])('refuses an effort key in models.%s', (harness) => {
    const result = ConfigSchema.safeParse({
      ...base,
      harness,
      models: { [harness]: { effort: { fast: 'low' } } },
    })
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual([`models.${harness}`])
  })

  it('refuses a value that is not an effort, on a tier and on a step', () => {
    const tier = ConfigSchema.safeParse({
      ...base,
      harness: 'claude-code',
      models: { claudeCode: { effort: { fast: 'x' } } },
    })
    expect(tier.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['models.claudeCode.effort.fast'])
    const step = ConfigSchema.safeParse({
      ...base,
      harness: 'claude-code',
      pipelines: {
        main: {
          upstream: {
            start: 'analysis',
            steps: {
              analysis: agentStep({ onPass: 'tickets', effort: 'x' }),
              tickets: agentStep({ onPass: 'DELIVER' }),
            },
          },
        },
      },
    })
    expect(step.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['pipelines.main.upstream.steps.analysis'])
    const control = ConfigSchema.safeParse({
      ...base,
      harness: 'claude-code',
      pipelines: {
        main: {
          upstream: {
            start: 'analysis',
            steps: {
              analysis: agentStep({ onPass: 'tickets', effort: 'high' }),
              tickets: agentStep({ onPass: 'DELIVER' }),
            },
          },
        },
      },
    })
    expect(control.success).toBe(true)
  })
})
