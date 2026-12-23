import { describe, expect, it } from 'vitest'
import type { PromptContext } from './context.ts'
import { defineSlots, required, resolveSlots, type SlotsInput, slotViews } from './slots.ts'

const ctx: Omit<PromptContext, 'slots'> = {
  harness: { name: 'claude-code', skillsDir: '.claude/skills', subagentTool: 'Task', contextFile: 'CLAUDE.md' },
  forge: {},
  project: { name: 'shop', language: 'en' },
  paths: { features: 'docs/features', scratch: '.scratch' },
}

const declared = defineSlots({
  checks: required(),
  testing: { writing: 'Write a test first.', naming: 'Name a test after its behaviour.' },
  greeting: ({ project }) => `Hello ${project.name}.`,
})

describe('resolveSlots', () => {
  it('keeps the defaults the project leaves out, deep in the tree', () => {
    const slots = resolveSlots(declared, { values: { checks: 'pnpm test', testing: { writing: 'Test after.' } }, ctx })
    expect(slots.testing).toEqual({ writing: 'Test after.', naming: 'Name a test after its behaviour.' })
    expect(slots.checks).toBe('pnpm test')
    expect(slots.greeting).toBe('Hello shop.')
  })

  it('refuses a required slot the project does not fill', () => {
    expect(() => resolveSlots(declared, { values: {}, ctx })).toThrow('checks: required, and not filled')
  })

  it('refuses a slot no declaration names', () => {
    const values = { checks: 'pnpm test', testing: { style: 'terse' } }
    expect(() => resolveSlots(declared, { values, ctx })).toThrow('testing.style: no such slot')
  })

  it('refuses an object where a slot expects text', () => {
    const values = { checks: { command: 'pnpm test' } }
    expect(() => resolveSlots(declared, { values, ctx })).toThrow('checks: expects text')
  })

  it('writes a function slot from the context, once, when read', () => {
    let calls = 0
    const values: SlotsInput<typeof declared> = {
      checks: 'pnpm test',
      testing: {
        writing: ({ slots: other }) => {
          calls += 1
          return `${String(other.checks)} must pass.`
        },
      },
    }
    const slots = resolveSlots(declared, { values, ctx })
    expect(calls).toBe(0)
    expect(slots.testing.writing).toBe('pnpm test must pass.')
    expect(slots.testing.writing).toBe('pnpm test must pass.')
    expect(calls).toBe(1)
  })

  it('refuses slots that read each other in a cycle', () => {
    const cyclic = defineSlots({
      a: ({ slots }) => String(slots.b),
      b: ({ slots }) => String(slots.a),
    })
    const slots = resolveSlots(cyclic, { values: {}, ctx })
    expect(() => slots.a).toThrow('slot a reads itself: a -> b -> a')
  })

  it('tells the slots a prompt reads, and the ones those read, not the others', () => {
    const chained = defineSlots({
      checks: 'make',
      style: 'terse',
      tests: ({ slots }) => `Run ${String(slots.checks)}.`,
    })
    const read: string[] = []
    const slots = resolveSlots(chained, { values: {}, ctx, onRead: (path) => read.push(path) })
    expect(read).toEqual([])
    expect(slots.tests).toBe('Run make.')
    expect(read).toEqual(['tests', 'checks'])
  })
})

describe('slotViews', () => {
  it('lists each slot in order, with its text, its default and whether the project fills it', () => {
    expect(slotViews(declared, { values: { checks: 'pnpm test', greeting: 'Hi.' }, ctx })).toEqual([
      { path: 'checks', filled: true, text: 'pnpm test', byDefault: undefined },
      { path: 'testing.writing', filled: false, text: 'Write a test first.', byDefault: 'Write a test first.' },
      {
        path: 'testing.naming',
        filled: false,
        text: 'Name a test after its behaviour.',
        byDefault: 'Name a test after its behaviour.',
      },
      { path: 'greeting', filled: true, text: 'Hi.', byDefault: 'Hello shop.' },
    ])
  })
})
