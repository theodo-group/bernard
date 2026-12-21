import { aRenderContext } from '@bernard/testing/render'
import { describe, expect, it } from 'vitest'
import type { SourceFile } from './sources.ts'
import { createRenderer, declaredSlots, type RenderContext } from './templates.ts'

const context: RenderContext = aRenderContext()

const file = (content: string, label = 'core/skills/review/SKILL.md'): SourceFile => ({ label, content })
const files = (entries: Record<string, string>) =>
  new Map(Object.entries(entries).map(([name, content]) => [name, file(content, `core/fragments/${name}.md`)]))

describe('createRenderer', () => {
  it('fills variables and keeps a slot default when the overlay leaves it empty', () => {
    const { render } = createRenderer(new Map(), new Map())
    const body = 'Review {{project.name}} in {{project.language}}.\n{{#slot "review.extra"}}\nNo extra rule.\n{{/slot}}'
    expect(render(file(body), context)).toBe('Review Acme in French.\nNo extra rule.\n')
  })

  it('replaces a slot with the overlay content, rendered with the same variables', () => {
    const { render } = createRenderer(new Map(), files({ 'review.extra': 'Follow {{project.name}} conventions.\n' }))
    expect(render(file('{{#slot "review.extra"}}\nNo extra rule.\n{{/slot}}'), context)).toBe(
      'Follow Acme conventions.\n',
    )
  })

  it('includes fragments, and fills the slots they declare', () => {
    const { render } = createRenderer(
      files({ contract: 'Contract.\n{{#slot "context.sources"}}\nDefault sources.\n{{/slot}}' }),
      files({ 'context.sources': 'docs/standards\n' }),
    )
    expect(render(file('{{> contract}}'), context)).toBe('Contract.\ndocs/standards\n')
  })

  it('fails on an unknown variable, naming the file', () => {
    const { render } = createRenderer(new Map(), new Map())
    expect(() => render(file('{{project.nmae}}'), context)).toThrow(/core\/skills\/review\/SKILL.md/)
  })

  it('rejects a slot used as a plain expression, even when the overlay fills it', () => {
    const { render } = createRenderer(new Map(), files({ 'review.extra': 'x' }))
    expect(() => render(file('{{slot "review.extra"}}'), context)).toThrow(/a slot must be a block/)
  })

  it('renders an escaped mustache literally', () => {
    const { render } = createRenderer(new Map(), new Map())
    expect(render(file('Write \\{{name}} literally.'), context)).toBe('Write {{name}} literally.')
  })
})

describe('declaredSlots', () => {
  it('lists the slots a template declares, nested ones included', () => {
    const content = '{{#slot "a"}}\nx {{#slot "b"}}y{{/slot}}\n{{/slot}}\n{{#slot "c"}}z{{/slot}}'
    expect(declaredSlots(file(content))).toEqual(['a', 'b', 'c'])
  })

  it('rejects a slot that is not a block', () => {
    expect(() => declaredSlots(file('{{slot "a"}}'))).toThrow(/a slot must be a block/)
  })

  it('rejects a slot whose name is not a string literal', () => {
    expect(() => declaredSlots(file('{{#slot name}}x{{/slot}}'))).toThrow(/a slot name must be a string literal/)
  })

  it('rejects a template that does not parse, naming the file', () => {
    expect(() => declaredSlots(file('{{#slot "a"}}'))).toThrow(/core\/skills\/review\/SKILL.md/)
  })
})
