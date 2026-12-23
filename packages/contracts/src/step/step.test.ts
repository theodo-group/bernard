import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { agent, defineAgent, definePrompt } from '#contracts/config.ts'
import { StepId } from '#contracts/ids.ts'
import { DEFAULT_GRAPH, deliveryGraphs, PipelineSchema } from '#contracts/pipeline/pipeline.ts'
import type { PromptContext } from '#contracts/prompt/context.ts'
import { agentStep, CORE_REVIEWERS, coreStep, PROMPT, recorded } from '#contracts-test/agent.ts'
import { edgesOf, failureRoutes, isAgent, isCall, isCommand, isGate, isParallel, passTarget, stepKind } from './step.ts'

describe('an agent step', () => {
  const ctx: PromptContext = {
    slots: {},
    harness: { name: 'claude-code', skillsDir: '.claude/skills', subagentTool: 'Task', contextFile: 'CLAUDE.md' },
    forge: {},
    project: { name: 'Acme', language: 'English' },
    paths: { features: 'docs/features', scratch: 'tmp/factory' },
  }
  const triage = definePrompt(z.strictObject({ label: z.string() }), ({ label }) => `Triage ${label}.`)
  const reviewer = defineAgent({ name: 'review-docs', description: 'Reviews the docs.', prompt: 'Review.' })
  const stepOf = (step: unknown) =>
    PipelineSchema.safeParse({
      delivery: { graphs: { ticket: { start: 'report', steps: { report: { onPass: 'DONE', ...Object(step) } } } } },
    })
  const parsedStep = (step: unknown) => stepOf(step).data?.delivery.graphs.ticket?.steps.report

  it('is what agent writes: a prompt and the options of the step', () => {
    const prompt = triage({ label: 'bug' })
    expect(agent(prompt, { onPass: 'DONE', model: 'deep', subagents: [reviewer] })).toEqual({
      prompt,
      onPass: 'DONE',
      model: 'deep',
      subagents: [reviewer],
    })
  })

  it('keeps its prompt and its subagents as a project builds them', () => {
    const prompt = triage({ label: 'bug' })
    const step = parsedStep({ prompt, subagents: [reviewer] })
    expect(step).toMatchObject({ subagents: [reviewer] })
    expect(step && 'prompt' in step ? step.prompt : undefined).toBe(prompt)
  })

  it('takes plain text as a prompt that writes it as is', () => {
    const step = parsedStep({ prompt: 'Summarise the run.' })
    const prompt = step && 'prompt' in step ? step.prompt : undefined
    expect(prompt && 'text' in prompt ? prompt.text(ctx) : undefined).toBe('Summarise the run.')
  })

  it('reads back what its JSON holds: the params of its prompt and the names of its subagents', () => {
    const written = recorded(PipelineSchema.parse({}))
    expect(written.delivery.graphs.ticket?.steps['code-review']).toMatchObject(coreStep({ subagents: CORE_REVIEWERS }))
    expect(recorded(PipelineSchema.parse(written))).toEqual(written)
  })

  it('refuses no prompt, empty text, an object that is no prompt, and a subagent that is not kebab-case', () => {
    expect(stepOf({}).success).toBe(false)
    expect(stepOf({ prompt: '' }).success).toBe(false)
    expect(stepOf({ prompt: { text: 'Triage.' } }).success).toBe(false)
    expect(stepOf({ prompt: PROMPT, subagents: ['Review Docs'] }).success).toBe(false)
  })

  it('takes no skill', () => {
    expect(stepOf({ prompt: PROMPT, skill: 'report' }).success).toBe(false)
  })

  it('makes the core graph, whose JSON is the same from one load to the next', () => {
    expect(JSON.stringify(DEFAULT_GRAPH)).toBe(JSON.stringify(recorded(DEFAULT_GRAPH)))
    expect(recorded(DEFAULT_GRAPH.steps.implement)).toEqual(coreStep({ onPass: 'validate' }))
  })
})

describe('a command step', () => {
  const graphWith = (steps: Record<string, unknown>) =>
    PipelineSchema.safeParse({
      delivery: { graphs: { ticket: { steps: { ...steps, report: agentStep({ onPass: 'DONE' }) } } } },
    })
  const lint = { onPass: 'report' }
  const withStep = (step: Record<string, unknown>) =>
    graphWith({ implement: agentStep({ onPass: 'lint' }), lint: { ...lint, ...step } })

  it('takes a command, or a script, and a timeout', () => {
    const parsed = withStep({ command: 'pnpm lint', timeout: '90s', onFail: 'implement', maxFailures: 1 })
    expect(parsed.data?.delivery.graphs.ticket?.steps.lint).toEqual({
      command: 'pnpm lint',
      timeout: '90s',
      onPass: 'report',
      onFail: 'implement',
      onExhausted: 'BLOCK',
      maxFailures: 1,
    })
    expect(withStep({ script: 'draft-pr.mjs' }).success).toBe(true)
  })

  it('refuses a step with both a command and a script', () => {
    expect(withStep({ command: 'pnpm lint', script: 'lint.sh' }).success).toBe(false)
  })

  it('reads a step with a prompt and neither a command nor a script as an agent step', () => {
    const step = withStep(agentStep({})).data?.delivery.graphs.ticket?.steps.lint
    expect(step && isCommand(step)).toBe(false)
    expect(step && isAgent(step)).toBe(true)
  })

  it('refuses an empty command', () => {
    expect(withStep({ command: '' }).success).toBe(false)
  })

  it.each(['../lint.sh', 'scripts/lint.sh', 'a..b'])(
    'refuses the script %s, which is not a file of .factory/scripts/',
    (script) => {
      expect(withStep({ script }).success).toBe(false)
    },
  )

  it.each(['model', 'skill', 'mode', 'handoff'])('refuses %s on a command step: it runs no model', (key) => {
    expect(withStep({ command: 'pnpm lint', [key]: 'x' }).success).toBe(false)
  })

  it('refuses an unknown onFail target', () => {
    expect(withStep({ command: 'x', onFail: 'nowhere' }).success).toBe(false)
  })

  it('takes an onFail map keyed on failure classes', () => {
    expect(withStep({ command: 'x', onFail: { lint: 'implement' } }).success).toBe(true)
  })

  it('is told apart by the guards', () => {
    const steps = deliveryGraphs(
      PipelineSchema.parse({
        delivery: {
          graphs: {
            ticket: {
              steps: {
                implement: agentStep({ onPass: 'lint' }),
                lint: { command: 'x', onPass: 'review' },
                review: { gate: true, onPass: 'report' },
                report: agentStep({ onPass: 'DONE' }),
              },
            },
          },
        },
      }).delivery,
    ).ticket?.steps
    expect(
      [steps?.implement, steps?.lint, steps?.review].map(
        (step) => step && [isGate(step), isCommand(step), isCall(step)],
      ),
    ).toEqual([
      [false, false, false],
      [false, true, false],
      [true, false, false],
    ])
  })
})

describe('the effort of a step', () => {
  it('parses on a step of the upstream and of a delivery graph', () => {
    const { upstream, delivery } = PipelineSchema.parse({
      upstream: {
        start: 'plan',
        steps: { plan: agentStep({ onPass: 'tickets', effort: 'low' }), tickets: agentStep({ onPass: 'DELIVER' }) },
      },
      delivery: {
        graphs: {
          api: { start: 'report', steps: { report: agentStep({ onPass: 'DONE', effort: 'max' }) } },
        },
      },
    })
    expect(upstream.steps.plan).toMatchObject({ effort: 'low' })
    expect(delivery.graphs.api?.steps.report).toMatchObject({ effort: 'max' })
  })

  it('refuses an effort on an interactive step', () => {
    const result = PipelineSchema.safeParse({
      upstream: {
        start: 'plan',
        steps: {
          plan: {
            interactive: true,
            prompt: 'Plan the feature.',
            description: 'Plans the feature.',
            onPass: 'tickets',
            effort: 'high',
          },
          tickets: agentStep({ onPass: 'DELIVER' }),
        },
      },
    })
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([['upstream', 'steps', 'plan', 'effort']])
  })

  it('refuses a value that is not an effort', () => {
    const result = PipelineSchema.safeParse({
      upstream: {
        start: 'plan',
        steps: { plan: agentStep({ onPass: 'tickets', effort: 'extreme' }), tickets: agentStep({ onPass: 'DELIVER' }) },
      },
    })
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([['upstream', 'steps', 'plan']])
    const control = PipelineSchema.safeParse({
      upstream: {
        start: 'plan',
        steps: { plan: agentStep({ onPass: 'tickets', effort: 'high' }), tickets: agentStep({ onPass: 'DELIVER' }) },
      },
    })
    expect(control.success).toBe(true)
  })

  it('sets no effort on a step of the core default pipeline', () => {
    const { upstream, delivery } = PipelineSchema.parse({})
    const steps = [
      ...Object.values(upstream.steps),
      ...Object.values(delivery.graphs).flatMap((graph) => Object.values(graph.steps)),
    ]
    expect(steps.filter((step) => 'effort' in step)).toEqual([])
  })
})

describe('a parallel step', () => {
  const graphWith = (steps: Record<string, unknown>) =>
    PipelineSchema.safeParse({
      delivery: { graphs: { ticket: { steps: { ...steps, report: agentStep({ onPass: 'DONE' }) } } } },
    })
  const within = (checks: Record<string, unknown>) =>
    graphWith({
      implement: agentStep({ onPass: 'checks' }),
      checks,
      validate: agentStep({}),
      'code-review': agentStep({}),
    })
  const refusals = (checks: Record<string, unknown>) =>
    within(checks).error?.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`)

  it('takes two lanes, and the route fields', () => {
    const parsed = within({
      parallel: ['validate', 'code-review'],
      onPass: 'report',
      onFail: 'implement',
      maxFailures: 1,
    })
    expect(parsed.data?.delivery.graphs.ticket?.steps.checks).toEqual({
      parallel: ['validate', 'code-review'],
      onPass: 'report',
      onFail: 'implement',
      onExhausted: 'BLOCK',
      maxFailures: 1,
    })
    expect(isParallel(parsed.data?.delivery.graphs.ticket?.steps.checks ?? {})).toBe(true)
  })

  it('refuses one lane', () => {
    expect(refusals({ parallel: ['validate'], onPass: 'DONE' })).toEqual([
      'delivery.graphs.ticket.steps.checks.parallel: Too small: expected array to have >=2 items',
      'delivery.graphs.ticket.steps.code-review.onPass: "code-review" needs an onPass: only a lane takes none',
    ])
  })

  it('refuses a lane that is not a declared step id', () => {
    expect(refusals({ parallel: ['validate', 'Code Review'], onPass: 'DONE' })).toEqual([
      'delivery.graphs.ticket.steps.checks.parallel.1: kebab-case',
      'delivery.graphs.ticket.steps.checks.parallel.1: kebab-case',
      'delivery.graphs.ticket.steps.checks.parallel.1: "Code Review" is not a step',
    ])
  })

  it('refuses a lane that is not a step of the graph', () => {
    expect(refusals({ parallel: ['validate', 'lint'], onPass: 'DONE' })).toEqual([
      'delivery.graphs.ticket.steps.checks.parallel.1: "lint" is not a step',
    ])
  })

  it('refuses a parallel step in a segment', () => {
    const segments = {
      review: {
        start: 'a',
        exits: ['done'],
        steps: {
          a: { parallel: ['b', 'c'], onPass: 'done' },
          b: agentStep({ onPass: 'done' }),
          c: agentStep({ onPass: 'done' }),
        },
      },
    }
    const result = PipelineSchema.safeParse({ delivery: { segments } })
    expect(result.success).toBe(false)
    const issue = result.error?.issues.find(({ path }) => path.join('.') === 'delivery.segments.review.steps.a')
    expect(issue).toMatchObject({ code: 'invalid_union' })
    expect(JSON.stringify(issue)).toContain('Unrecognized key: \\"parallel\\"')
  })

  it('routes like a run step, its lanes not being edges', () => {
    const step = within({ parallel: ['validate', 'code-review'], onPass: 'report', onFail: { validate: 'implement' } })
      .data?.delivery.graphs.ticket?.steps.checks
    if (step === undefined || !isParallel(step)) {
      throw new Error('no parallel step')
    }
    expect(failureRoutes(StepId.parse('checks'), step)).toEqual({ default: 'checks', validate: 'implement' })
    expect(edgesOf(step)).toEqual([
      { field: ['onPass'], target: 'report' },
      { field: ['onFail', 'validate'], target: 'implement' },
      { field: ['onExhausted'], target: 'BLOCK' },
    ])
  })
})

describe('the pass target of a step', () => {
  it('is its onPass', () => {
    expect(passTarget('implement', agentStep({ onPass: StepId.parse('validate'), onExhausted: 'BLOCK' }))).toBe(
      'validate',
    )
  })

  it('is refused for a lane, which has no onPass', () => {
    expect(() => passTarget('validate', agentStep({ onExhausted: 'BLOCK' }))).toThrow(
      '"validate" has no onPass: it is a lane of a parallel step',
    )
  })
})

describe('the kind of a step', () => {
  const pipeline = PipelineSchema.parse({
    upstream: {
      start: 'analysis',
      steps: {
        analysis: agentStep({ onPass: 'review-spec' }),
        'review-spec': { gate: true, onPass: 'plan' },
        plan: { interactive: true, prompt: 'Plan the feature.', description: 'Plans the feature.', onPass: 'scan' },
        scan: { command: 'pnpm scan', onPass: 'sync' },
        sync: { script: 'sync.mjs', onPass: 'tickets' },
        tickets: agentStep({ onPass: 'DELIVER' }),
      },
    },
    delivery: {
      graphs: {
        ticket: {
          steps: {
            implement: agentStep({ onPass: 'lint' }),
            lint: { command: 'pnpm lint', onPass: 'draft' },
            draft: { script: 'draft-pr.mjs', onPass: 'review' },
            review: { gate: true, onPass: 'report' },
            report: agentStep({ onPass: 'DONE' }),
          },
        },
      },
    },
  })
  const upstream = (id: string) => {
    const step = pipeline.upstream.steps[id]
    if (!step) {
      throw new Error(id)
    }
    return step
  }
  const delivery = (id: string) => {
    const step = pipeline.delivery.graphs.ticket?.steps[id]
    if (!step || 'parallel' in step || 'segment' in step) {
      throw new Error(id)
    }
    return step
  }

  it('is ai for a delivery skill step and an upstream skill step', () => {
    expect(stepKind(delivery('implement'))).toBe('ai')
    expect(stepKind(upstream('analysis'))).toBe('ai')
    expect(stepKind(upstream('tickets'))).toBe('ai')
  })

  it('is command for a delivery or an upstream command or script', () => {
    expect(stepKind(delivery('lint'))).toBe('command')
    expect(stepKind(delivery('draft'))).toBe('command')
    expect(stepKind(upstream('scan'))).toBe('command')
    expect(stepKind(upstream('sync'))).toBe('command')
  })

  it('is human for a delivery or an upstream gate and an upstream interactive step', () => {
    expect(stepKind(delivery('review'))).toBe('human')
    expect(stepKind(upstream('review-spec'))).toBe('human')
    expect(stepKind(upstream('plan'))).toBe('human')
  })
})
