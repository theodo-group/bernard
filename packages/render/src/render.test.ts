import { aFolder, aRenderContext } from '@bernard/testing/render'
import { describe, expect, it } from 'vitest'
import { type Override, render } from './render.ts'
import { loadTree } from './sources.ts'
import type { RenderContext } from './templates.ts'

const context: RenderContext = aRenderContext()

const tree = (files: Record<string, string>, label: string) => loadTree(aFolder(files), label)

const skill = (name: string, { body, extra = '' }: { body: string; extra?: string }) =>
  `---\nname: ${name}\ndescription: Does ${name}.\n${extra}---\n\n${body}\n`

function run(
  core: Record<string, string>,
  { overlay = {}, overrides = [] }: { overlay?: Record<string, string>; overrides?: Override[] } = {},
) {
  return render({ core: tree(core, 'core'), overlay: tree(overlay, '.factory'), context, overrides })
}

describe('render', () => {
  it('renders a skill with the variables of the project', () => {
    const out = run({
      'skills/review/SKILL.md': skill('review', { body: 'Review {{project.name}} in {{project.language}}.' }),
    })
    expect(out.skills[0]?.body).toBe('Review Acme in French.\n')
  })

  it('rejects an overlay slot that no template declares', () => {
    expect(() =>
      run(
        { 'skills/review/SKILL.md': skill('review', { body: 'Body' }) },
        { overlay: { 'slots/review.typo.md': 'x' } },
      ),
    ).toThrow(/no template declares slot "review.typo"/)
  })

  it('fills the slots a fragment declares from the overlay', () => {
    const out = run(
      {
        'agents/review-tests.md': '---\nname: review-tests\ndescription: Reviews tests.\n---\n\n{{> contract}}',
        'fragments/contract.md': 'Contract.\n{{#slot "context.sources"}}\nDefault sources.\n{{/slot}}',
      },
      { overlay: { 'slots/context.sources.md': 'docs/standards\n' } },
    )
    expect(out.agents[0]?.body).toBe('Contract.\ndocs/standards\n')
  })

  it('fails on an unknown variable, naming the file', () => {
    expect(() => run({ 'skills/review/SKILL.md': skill('review', { body: '{{project.nmae}}' }) })).toThrow(
      /core\/skills\/review\/SKILL.md/,
    )
  })

  it('copies non-Markdown files of a skill verbatim', () => {
    const out = run({
      'skills/review/SKILL.md': skill('review', { body: 'Body' }),
      'skills/review/scripts/run.mjs': 'const t = `{{not a template}}`\n',
    })
    expect(out.skills[0]?.files).toEqual([{ path: 'scripts/run.mjs', content: 'const t = `{{not a template}}`\n' }])
  })

  it('rejects a frontmatter field that is not portable', () => {
    expect(() =>
      run({ 'skills/review/SKILL.md': skill('review', { body: 'Body', extra: 'allowed-tools: Bash\n' }) }),
    ).toThrow(/invalid frontmatter/)
  })

  it('rejects a skill whose name does not match its folder', () => {
    expect(() => run({ 'skills/review/SKILL.md': skill('reviews', { body: 'Body' }) })).toThrow(
      /must match the folder name/,
    )
  })

  it('rejects an agent whose name does not match its file', () => {
    expect(() =>
      run({ 'agents/review-tests.md': '---\nname: other\ndescription: Reviews tests.\n---\n\nBody' }),
    ).toThrow(/must match the file name/)
  })

  it('rejects a template without frontmatter', () => {
    expect(() => run({ 'skills/review/SKILL.md': 'Body' })).toThrow(/missing --- frontmatter ---/)
  })

  it('rejects a slot used as a plain expression', () => {
    expect(() => run({ 'skills/review/SKILL.md': skill('review', { body: '{{slot "review.extra"}}' }) })).toThrow(
      /a slot must be a block/,
    )
  })
})

describe('overrides', () => {
  const core = { 'skills/review/SKILL.md': skill('review', { body: 'Core review.' }) }
  const overlay = { 'skills/review/SKILL.md': skill('review', { body: 'Project review.' }) }

  it('refuses an undeclared replacement of a core item', () => {
    expect(() => run(core, { overlay })).toThrow(/without declaring it/)
  })

  it('lets a declared override win and fingerprints the core item it replaces', () => {
    const out = run(core, { overlay, overrides: [{ kind: 'skill', name: 'review' }] })
    expect(out.skills[0]?.body).toBe('Project review.\n')
    expect(out.overrides).toEqual([
      { kind: 'skill', name: 'review', coreHash: expect.stringMatching(/^[0-9a-f]{64}$/) },
    ])
  })

  it('refuses an override of an item the core does not have', () => {
    expect(() => run({}, { overlay, overrides: [{ kind: 'skill', name: 'review' }] })).toThrow(
      /the core has no such skill/,
    )
  })

  it('lets the overlay add new items without any declaration', () => {
    const out = run(core, { overlay: { 'skills/deploy/SKILL.md': skill('deploy', { body: 'Deploy.' }) } })
    expect(out.skills.map((s) => s.name).sort()).toEqual(['deploy', 'review'])
  })

  it('refuses a declared override the overlay does not provide', () => {
    expect(() => run(core, { overlay: {}, overrides: [{ kind: 'skill', name: 'review' }] })).toThrow(
      /\.factory\/ does not provide it/,
    )
  })
})
