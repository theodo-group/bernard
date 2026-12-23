import { defineAgent, definePrompt, factoryConfigSchema, resolvePipeline, z } from '@bernard/contracts/config'
import { coreSlots } from '@bernard/contracts/core/slots'
import { StepId } from '@bernard/contracts/ids'
import { PipelineSchema } from '@bernard/contracts/pipeline/pipeline'
import type { PromptContext } from '@bernard/contracts/prompt/context'
import { anAttemptRef, aStepRequest } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import { launchOf, PromptError, promptAt, promptContext, recordedPromptProblems } from './prompts.ts'
import { RENDERED_FOLDERS } from './targets.ts'

const write = definePrompt(
  z.strictObject({ depth: z.string() }),
  ({ depth }, { slots, project }: PromptContext<{ release: { notes: string } }>) =>
    `Write it ${depth} for ${project.name}. ${slots.release.notes}`,
)

const PIPELINES = {
  main: {
    upstream: {
      start: 'plan',
      steps: {
        plan: { prompt: 'Plan the feature.', onPass: 'tickets' },
        tickets: { prompt: 'Cut the tickets.', onPass: 'DELIVER' },
      },
    },
    delivery: {
      graphs: {
        ticket: {
          start: 'build',
          steps: {
            build: { segment: 'build', exits: { built: 'report' } },
            report: { prompt: 'Report.', onPass: 'DONE' },
          },
        },
      },
    },
  },
}

const configOf = (fields: Record<string, unknown> = {}) =>
  factoryConfigSchema(RENDERED_FOLDERS).parse({
    harness: 'claude-code',
    project: { name: 'Acme' },
    adapters: { forge: { type: 'github' } },
    ownSlots: { release: { notes: ({ harness }: PromptContext) => `Note it in ${harness.contextFile}.` } },
    segments: {
      build: {
        start: 'write',
        exits: ['built'],
        steps: { write: { prompt: write({ depth: 'deep' }), onPass: 'built', handoff: 'implement' } },
      },
    },
    pipelines: PIPELINES,
    ...fields,
  })

const config = configOf()
const ctx = promptContext(config)
const inSegment = StepId.parse('build--write')

const DEFAULT_THRESHOLD =
  'Log only what the request and the documents left open and that a person other than you would have chosen differently or would want to know: a choice between two readings of the ticket, a trade-off, an assumption. Never log a choice the code style or a rule of the project settles, or a detail cheap to change.'

describe('the decision threshold of a step', () => {
  const plan = aStepRequest({ ref: anAttemptRef({ step: StepId.parse('plan') }), prompt: { freeText: true } })
  const inCall = aStepRequest({
    ref: anAttemptRef({ step: inSegment }),
    graph: 'ticket',
    prompt: { params: { depth: 'deep' } },
  })
  const thresholds = (filled: ReturnType<typeof configOf>) =>
    [plan, inCall].map(
      (request) => launchOf(filled, { pipeline: 'main', request, ctx: promptContext(filled) }).decisionThreshold,
    )

  it("gives every step the core's default when the project leaves the slot", () => {
    expect(thresholds(config)).toEqual([DEFAULT_THRESHOLD, DEFAULT_THRESHOLD])
  })

  it('gives every step the text a project puts in place of the default', () => {
    const replaced = configOf({ slots: { decisionThreshold: 'Log every assumption.' } })
    expect(thresholds(replaced)).toEqual(['Log every assumption.', 'Log every assumption.'])
  })

  it("gives every step the core's default with what a project adds to it", () => {
    const extended = configOf({
      slots: { decisionThreshold: `${coreSlots.decisionThreshold} Log every new dependency.` },
    })
    const text = `${DEFAULT_THRESHOLD} Log every new dependency.`
    expect(thresholds(extended)).toEqual([text, text])
  })

  it('refuses to start a step whose prompt context has no text for the threshold', () => {
    expect(() => launchOf(config, { pipeline: 'main', request: plan, ctx: { ...ctx, slots: {} } })).toThrow(
      new PromptError('the slot decisionThreshold holds no text'),
    )
  })
})

describe('the prompt of an agent step', () => {
  it('starts a step of free text from its text, with no subagent', () => {
    const request = aStepRequest({ ref: anAttemptRef({ step: StepId.parse('plan') }), prompt: { freeText: true } })
    expect(launchOf(config, { pipeline: 'main', request, ctx })).toMatchObject({
      prompt: 'Plan the feature.',
      subagents: [],
    })
  })

  it('writes a step inside a segment call from its params and the slots the project fills', () => {
    const request = aStepRequest({
      ref: anAttemptRef({ step: inSegment }),
      graph: 'ticket',
      prompt: { params: { depth: 'deep' } },
    })
    expect(launchOf(config, { pipeline: 'main', request, ctx }).prompt).toBe(
      'Write it deep for Acme. Note it in CLAUDE.md.',
    )
  })

  it('puts the text a project gives a slot in place of its default', () => {
    const filled = configOf({ slots: { release: { notes: 'Add a line to CHANGELOG.md.' } } })
    const request = aStepRequest({
      ref: anAttemptRef({ step: inSegment }),
      graph: 'ticket',
      prompt: { params: { depth: 'deep' } },
    })
    expect(launchOf(filled, { pipeline: 'main', request, ctx: promptContext(filled) }).prompt).toBe(
      'Write it deep for Acme. Add a line to CHANGELOG.md.',
    )
  })

  it('refuses to start a step whose recorded params the config no longer gives', () => {
    const request = aStepRequest({
      ref: anAttemptRef({ step: inSegment }),
      graph: 'ticket',
      prompt: { params: { depth: 'shallow' } },
    })
    expect(() => launchOf(config, { pipeline: 'main', request, ctx })).toThrow(
      'the prompt of step "build--write" of the graph "ticket" of the pipeline "main" was recorded with {"params":{"depth":"shallow"}}, and the config now gives it {"params":{"depth":"deep"}}: the session cannot start from it',
    )
  })

  it('refuses to start a step whose recorded subagents the config no longer gives', () => {
    const request = aStepRequest({
      ref: anAttemptRef({ step: inSegment }),
      graph: 'ticket',
      prompt: { params: { depth: 'deep' } },
      subagents: ['proofreader'],
    })
    expect(() => launchOf(config, { pipeline: 'main', request, ctx })).toThrow(
      'the subagents of step "build--write" of the graph "ticket" of the pipeline "main" were recorded as ["proofreader"], and the config now gives it []: the session cannot start from it',
    )
  })

  it('writes the core code review and each of its reviewers from the core slots, as the project fills them', () => {
    const core = configOf({ pipelines: undefined, slots: { checks: { command: 'Run `pnpm check`.' } } })
    const request = aStepRequest({
      ref: anAttemptRef({ step: StepId.parse('code-review') }),
      graph: 'ticket',
      prompt: { params: {} },
      subagents: ['review-quality', 'review-security-bugs', 'review-tests'],
    })
    const launch = launchOf(core, { pipeline: 'default', request, ctx: promptContext(core) })
    expect(launch.prompt).toContain('Run `pnpm check`.')
    expect(launch.subagents.map(({ name, model }) => ({ name, model }))).toEqual([
      { name: 'review-quality', model: 'deep' },
      { name: 'review-security-bugs', model: 'deep' },
      { name: 'review-tests', model: 'deep' },
    ])
    expect(launch.subagents[0]?.prompt).toContain('You are `review-quality`.')
    expect(launch.subagents[0]?.tools).toEqual(['read', 'grep', 'find', 'bash', 'write'])
  })

  it('finds an upstream step without a graph, and names a step the config does not have', () => {
    expect(promptAt(config, { pipeline: 'main', step: StepId.parse('tickets') }).prompt.toJSON()).toEqual({
      freeText: true,
    })
    expect(() => promptAt(config, { pipeline: 'main', graph: 'ticket', step: StepId.parse('write') })).toThrow(
      new PromptError('the config has no step "write" of the graph "ticket" of the pipeline "main"'),
    )
  })
})

describe('a recorded pipeline checked against the config', () => {
  const recorded = () => {
    const chosen = resolvePipeline(config, 'main')
    if ('error' in chosen) {
      throw new Error(chosen.error)
    }
    return { name: 'main', pipeline: PipelineSchema.parse(JSON.parse(JSON.stringify(chosen.pipeline))) }
  }

  it('runs on the config that wrote it', () => {
    expect(recordedPromptProblems(config, recorded())).toEqual([])
  })

  it('names each agent step the config dropped, turned into a command, or gives other params', () => {
    const changed = configOf({
      segments: {
        build: {
          start: 'write',
          exits: ['built'],
          steps: { write: { prompt: write({ depth: 'light' }), onPass: 'built', handoff: 'implement' } },
        },
      },
      pipelines: {
        main: {
          ...PIPELINES.main,
          upstream: {
            start: 'tickets',
            steps: { tickets: { command: 'make tickets', onPass: 'DELIVER' } },
          },
        },
      },
    })
    expect(recordedPromptProblems(changed, recorded())).toEqual([
      'the config has no step "plan" of the pipeline "main"',
      'step "tickets" of the pipeline "main" is no longer an agent step in the config',
      'the prompt of step "build--write" of the graph "ticket" of the pipeline "main" was recorded with {"params":{"depth":"deep"}}, and the config now gives it {"params":{"depth":"light"}}',
    ])
  })

  it('names each agent step whose subagents the config changed', () => {
    const proofreader = defineAgent({ name: 'proofreader', description: 'Proofreads.', prompt: 'Proofread.' })
    const withProofreader = configOf({
      segments: {
        build: {
          start: 'write',
          exits: ['built'],
          steps: {
            write: {
              prompt: write({ depth: 'deep' }),
              subagents: [proofreader],
              onPass: 'built',
              handoff: 'implement',
            },
          },
        },
      },
    })
    expect(recordedPromptProblems(withProofreader, recorded())).toEqual([
      'the subagents of step "build--write" of the graph "ticket" of the pipeline "main" were recorded as [], and the config now gives it ["proofreader"]',
    ])
  })
})
