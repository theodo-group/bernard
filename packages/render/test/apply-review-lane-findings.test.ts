import { resolve } from 'node:path'
import { aFolder, aRenderContext } from '@bernard/testing/render'
import { expect, it } from 'vitest'
import { render } from '#render/render.ts'
import { loadTree } from '#render/sources.ts'

it("tells apply-review to answer another lane's findings in the fields its handoff adds beside findingsFrom", () => {
  const core = loadTree(resolve(import.meta.dirname, '../../../core'), 'core')
  const overlay = loadTree(aFolder({}), '.factory')

  const out = render({ core, overlay, context: aRenderContext(), overrides: [] })
  const body = out.skills.find((s) => s.name === 'apply-review')?.body ?? ''

  expect(body).toContain(
    'No review handoff: `blocked`, saying which is missing. When the failures also hold the handoff of another lane of the review, answer its findings in the fields your handoff adds beside `findingsFrom`, if it has any.',
  )
})
