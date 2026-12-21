import { resolve } from 'node:path'
import { aFolder, aRenderContext } from '@bernard/testing/render'
import { expect, it } from 'vitest'
import { render } from '#render/render.ts'
import { loadTree } from '#render/sources.ts'

it('renders the core tickets skill with the routing, git grep and tracker key rules', () => {
  const core = loadTree(resolve(import.meta.dirname, '../../../core'), 'core')
  const overlay = loadTree(aFolder({}), '.factory')

  const out = render({ core, overlay, context: aRenderContext(), overrides: [] })
  const body = out.skills.find((s) => s.name === 'tickets')?.body ?? ''

  expect(body).toContain('Route each ticket to the graph whose description fits it, and name it in `graph`')
  expect(body).toContain('every file `git grep` finds naming it')
  expect(body).toContain('return its key as `trackerKey`')
})
