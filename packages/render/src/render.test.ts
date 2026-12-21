import { definePrompt } from '@bernard/contracts/prompt/prompt'
import { defineAgent } from '@bernard/contracts/prompt/subagent'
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
    const out = renderSkills({ skills: { review: skill({ argumentHint: '[base-ref]' }) } }, ctx)
    expect(out.skills).toEqual([
      {
        name: 'review',
        frontmatter: { name: 'review', description: 'Reviews the change.', 'argument-hint': '[base-ref]' },
        body: 'Review Acme.',
      },
    ])
  })

  it('renders a skill given as plain text', () => {
    const out = renderSkills({ skills: { greet: skill({ prompt: 'Say hello.', disableModelInvocation: true }) } }, ctx)
    expect(out.skills[0]?.body).toBe('Say hello.')
    expect(out.skills[0]?.frontmatter['disable-model-invocation']).toBe(true)
  })

  it('renders only the subagents a skill launches, once each', () => {
    const skills = { review: skill({ subagents: [reviewer()] }), 'review-again': skill({ subagents: [reviewer()] }) }
    expect(renderSkills({ skills }, ctx).agents).toEqual([
      {
        name: 'review-tests',
        frontmatter: { name: 'review-tests', description: 'Reviews tests.', tools: ['read'], model: 'deep' },
        body: 'Read the bundle.',
      },
    ])
    expect(renderSkills({ skills: { review: skill() } }, ctx).agents).toEqual([])
  })

  it('refuses two different subagents of the same name', () => {
    const skills = {
      review: skill({ subagents: [reviewer()] }),
      'review-again': skill({ subagents: [reviewer('Reviews the tests again.')] }),
    }
    expect(() => renderSkills({ skills }, ctx)).toThrow(RenderError)
  })

  it('refuses a description longer than a harness takes', () => {
    expect(() => renderSkills({ skills: { review: skill({ description: 'x'.repeat(1025) }) } }, ctx)).toThrow(
      /skills\.review/,
    )
  })
})
