import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import type { PromptContext } from './context.ts'
import { definePrompt, freeText, isPrompt, PromptRecordSchema, promptRecord, toPrompt } from './prompt.ts'

const ctx: PromptContext = {
  slots: { checks: 'pnpm test' },
  harness: { name: 'claude-code', skillsDir: '.claude/skills', subagentTool: 'Task', contextFile: 'CLAUDE.md' },
  forge: {},
  project: { name: 'shop', language: 'en' },
  paths: { features: 'docs/features', scratch: '.scratch' },
}

const implement = definePrompt(
  z.strictObject({ ticket: z.string().min(1), retries: z.number().int().optional() }),
  ({ ticket }, { slots }) => `Implement ${ticket}, then run ${String(slots.checks)}.`,
)

const report = definePrompt(z.strictObject({}), (_params, { project }) => `Report on ${project.name}.`)

describe('a prompt', () => {
  it('writes its text from its params and the context', () => {
    expect(implement({ ticket: '#42' }).text(ctx)).toBe('Implement #42, then run pnpm test.')
  })

  it('needs no params when its schema takes none', () => {
    expect(report().text(ctx)).toBe('Report on shop.')
  })

  it('refuses params its schema rejects, with the schema message', () => {
    expect(() => implement({ ticket: '' })).toThrow(/too_small/)
    expect(() => implement({ ticket: '#42', retries: 1.5 })).toThrow(/expected int/i)
  })

  it('records its params, never its text', () => {
    expect(JSON.parse(JSON.stringify(implement({ ticket: '#42' })))).toEqual({ params: { ticket: '#42' } })
    expect(promptRecord(report())).toEqual({ params: {} })
  })

  it('records free text as free text, never the text itself', () => {
    expect(JSON.parse(JSON.stringify(freeText('Say hello.')))).toEqual({ freeText: true })
    expect(promptRecord('Say hello.')).toEqual({ freeText: true })
  })

  it('reads back as a prompt record', () => {
    expect(PromptRecordSchema.parse(promptRecord(implement({ ticket: '#42', retries: 2 })))).toEqual({
      params: { ticket: '#42', retries: 2 },
    })
    expect(PromptRecordSchema.safeParse({ freeText: false }).success).toBe(false)
  })

  it('turns free text into a prompt that writes it as is', () => {
    expect(toPrompt('Say hello.').text(ctx)).toBe('Say hello.')
  })
})

describe('isPrompt', () => {
  it('recognises a prompt, free text and a prompt another copy of the module made', () => {
    const otherCopy = { [Symbol.for('@theodo/bernard/prompt')]: 'Prompt', params: {}, text: () => '' }
    expect(isPrompt(implement({ ticket: '#42' }))).toBe(true)
    expect(isPrompt('Say hello.')).toBe(true)
    expect(isPrompt(otherCopy)).toBe(true)
  })

  it('refuses what is not a prompt', () => {
    expect(isPrompt({ params: {}, text: () => '' })).toBe(false)
    expect(isPrompt({ [Symbol('@theodo/bernard/prompt')]: 'Prompt' })).toBe(false)
    expect(isPrompt(undefined)).toBe(false)
  })
})
