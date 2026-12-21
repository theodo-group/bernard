import { aFolder, aRenderContext } from '@bernard/testing/render'
import { expect, it } from 'vitest'
import { render } from '#render/render.ts'
import { loadTree } from '#render/sources.ts'
import type { RenderContext } from '#render/templates.ts'

const context: RenderContext = aRenderContext()

it('renders a core from disk with the slots, the override and the added skill of an overlay', () => {
  const core = loadTree(
    aFolder({
      'skills/review/SKILL.md':
        '---\nname: review\ndescription: Reviews.\n---\n\n{{> contract}}\nFor {{project.name}}.',
      'skills/plan/SKILL.md': '---\nname: plan\ndescription: Plans.\n---\n\nCore plan.',
      'skills/plan/scripts/run.mjs': 'const t = `{{dropped}}`\n',
      'agents/review-tests.md': '---\nname: review-tests\ndescription: Reviews tests.\n---\n\n{{> contract}}',
      'fragments/contract.md': 'Contract.\n{{#slot "context.sources"}}\nDefault sources.\n{{/slot}}',
    }),
    'core',
  )
  const overlay = loadTree(
    aFolder({
      'skills/plan/SKILL.md': '---\nname: plan\ndescription: Plans.\n---\n\nProject plan.',
      'skills/deploy/SKILL.md': '---\nname: deploy\ndescription: Deploys.\n---\n\nDeploy.',
      'slots/context.sources.md': 'docs/standards\n',
    }),
    '.factory',
  )

  const out = render({ core, overlay, context, overrides: [{ kind: 'skill', name: 'plan' }] })

  expect(out.skills.map((s) => [s.name, s.body])).toEqual([
    ['plan', 'Project plan.'],
    ['review', 'Contract.\ndocs/standards\nFor Acme.'],
    ['deploy', 'Deploy.'],
  ])
  expect(out.agents.map((a) => [a.name, a.body])).toEqual([['review-tests', 'Contract.\ndocs/standards\n']])
  expect(out.skills.find((s) => s.name === 'plan')?.files).toEqual([])
  expect(out.overrides.map((o) => o.name)).toEqual(['plan'])
})

const skillMd = (name: string, body: string): string => `---\nname: ${name}\ndescription: Does ${name}.\n---\n\n${body}`

it('renders a grouped overlay skill like a flat one', () => {
  const core = loadTree(aFolder({}), 'core')
  const flat = loadTree(
    aFolder({ 'skills/tickets/SKILL.md': skillMd('tickets', 'T'), 'skills/tickets/scripts/x': 'x' }),
    '.factory',
  )
  const grouped = loadTree(
    aFolder({ 'skills/planning/tickets/SKILL.md': skillMd('tickets', 'T'), 'skills/planning/tickets/scripts/x': 'x' }),
    '.factory',
  )

  const out = render({ core, overlay: grouped, context, overrides: [] })

  expect(out.skills.map((s) => [s.name, s.body, s.files])).toEqual([
    ['tickets', 'T', [{ path: 'scripts/x', content: 'x' }]],
  ])
  expect(out).toEqual(render({ core, overlay: flat, context, overrides: [] }))
})

it('overrides a flat core skill with a grouped overlay skill of the same name', () => {
  const core = loadTree(aFolder({ 'skills/pull-request/SKILL.md': skillMd('pull-request', 'Core.') }), 'core')
  const overlay = loadTree(
    aFolder({ 'skills/delivery/pull-request/SKILL.md': skillMd('pull-request', 'Project.') }),
    '.factory',
  )

  const out = render({ core, overlay, context, overrides: [{ kind: 'skill', name: 'pull-request' }] })

  expect(out.skills.map((s) => [s.name, s.body])).toEqual([['pull-request', 'Project.']])
})
