import { PipelineDefinitionSchema } from '@bernard/contracts/pipeline/pipeline'
import { definePrompt } from '@bernard/contracts/prompt/prompt'
import { defineAgent } from '@bernard/contracts/prompt/subagent'
import { interactive } from '@bernard/contracts/step/step-input'
import { aPromptContext } from '@bernard/testing/render'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { RenderError, renderSkills } from './render.ts'

const ctx = aPromptContext()

const review = definePrompt(z.strictObject({}), (_params, { project }) => `Review ${project.name}.`)

const reviewer = (description = 'Reviews tests.') =>
  defineAgent({ name: 'review-tests', description, tools: ['read'], model: 'deep', prompt: 'Read the bundle.' })

type Skills = Parameters<typeof renderSkills>[0]['skills']

const skill = (overrides: Partial<Skills[string]> = {}): Skills[string] => ({
  description: 'Reviews the change.',
  prompt: review(),
  ...overrides,
})

describe('renderSkills', () => {
  it('renders each declared skill, its body written from the context', () => {
    const out = renderSkills({ skills: { review: skill({ argumentHint: '[base-ref]' }) }, pipelines: {} }, ctx)
    expect(out.skills).toEqual([
      {
        name: 'review',
        frontmatter: { name: 'review', description: 'Reviews the change.', 'argument-hint': '[base-ref]' },
        body: 'Review Acme.',
      },
    ])
  })

  it('renders a skill given as plain text', () => {
    const out = renderSkills(
      { skills: { greet: skill({ prompt: 'Say hello.', disableModelInvocation: true }) }, pipelines: {} },
      ctx,
    )
    expect(out.skills[0]?.body).toBe('Say hello.')
    expect(out.skills[0]?.frontmatter['disable-model-invocation']).toBe(true)
  })

  it('renders only the subagents a skill launches, once each', () => {
    const skills = { review: skill({ subagents: [reviewer()] }), 'review-again': skill({ subagents: [reviewer()] }) }
    expect(renderSkills({ skills, pipelines: {} }, ctx).agents).toEqual([
      {
        name: 'review-tests',
        frontmatter: { name: 'review-tests', description: 'Reviews tests.', tools: ['read'], model: 'deep' },
        body: 'Read the bundle.',
      },
    ])
    expect(renderSkills({ skills: { review: skill() }, pipelines: {} }, ctx).agents).toEqual([])
  })

  it('refuses two different subagents of the same name', () => {
    const skills = {
      review: skill({ subagents: [reviewer()] }),
      'review-again': skill({ subagents: [reviewer('Reviews the tests again.')] }),
    }
    expect(() => renderSkills({ skills, pipelines: {} }, ctx)).toThrow(RenderError)
  })

  it('refuses a description longer than a harness takes', () => {
    expect(() =>
      renderSkills({ skills: { review: skill({ description: 'x'.repeat(1025) }) }, pipelines: {} }, ctx),
    ).toThrow(/skills\.review/)
  })

  const pipelinesWith = (plans: Record<string, ReturnType<typeof interactive>>) =>
    z
      .record(z.string(), PipelineDefinitionSchema)
      .parse(
        Object.fromEntries(
          Object.entries(plans).map(([name, plan]) => [
            name,
            { upstream: { start: 'plan', steps: { plan, tickets: { prompt: 'Cut.', onPass: 'DELIVER' } } } },
          ]),
        ),
      )
  const planStep = (prompt = review()) =>
    interactive(prompt, { description: 'Plans with the developer.', subagents: [reviewer()], onPass: 'tickets' })

  it('renders the prompt of an interactive step as a skill named after it, which only a human calls', () => {
    const out = renderSkills({ skills: {}, pipelines: pipelinesWith({ feature: planStep() }) }, ctx)
    expect(out.skills).toEqual([
      {
        name: 'plan',
        frontmatter: { name: 'plan', description: 'Plans with the developer.', 'disable-model-invocation': true },
        body: 'Review Acme.',
      },
    ])
    expect(out.agents.map(({ name }) => name)).toEqual(['review-tests'])
  })

  it('renders once the skill the steps of two pipelines share', () => {
    const pipelines = pipelinesWith({ feature: planStep(), bugfix: planStep() })
    expect(renderSkills({ skills: {}, pipelines }, ctx).skills).toHaveLength(1)
  })

  it('refuses two different skills of the same name, naming where each one is declared', () => {
    const other = definePrompt(z.strictObject({}), () => 'Plan the fix.')
    expect(() =>
      renderSkills({ skills: {}, pipelines: pipelinesWith({ feature: planStep(), bugfix: planStep(other()) }) }, ctx),
    ).toThrow(
      'pipelines.bugfix.upstream.steps.plan: pipelines.feature.upstream.steps.plan already renders another skill',
    )
    expect(() =>
      renderSkills({ skills: { plan: skill() }, pipelines: pipelinesWith({ feature: planStep() }) }, ctx),
    ).toThrow('pipelines.feature.upstream.steps.plan: skills.plan already renders another skill named "plan"')
  })
})
