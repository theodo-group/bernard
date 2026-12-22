import { resolve } from 'node:path'
import { aFolder, aRenderContext } from '@bernard/testing/render'
import { expect, it } from 'vitest'
import { render } from '#render/render.ts'
import { loadTree } from '#render/sources.ts'

const SCREENSHOTS_BULLET =
  "  - The feature's screenshots, in `featureSection`, after every other paragraph of the template and before the drafted issues."

const renderPrepare = (slots: Record<string, string>): string[] => {
  const core = loadTree(resolve(import.meta.dirname, '../../../core'), 'core')
  const overlay = loadTree(aFolder(slots), '.factory')
  const out = render({ core, overlay, context: aRenderContext(), overrides: [] })
  return (out.skills.find((s) => s.name === 'prepare')?.body ?? '').trimEnd().split('\n')
}

it("adds no screenshots paragraph to the feature's pull request when the project leaves the slot empty", () => {
  expect(renderPrepare({}).slice(-2)).toEqual([
    "  - `featureCloses`: the one line that closes the feature's issue when the pull request merges. The feature has no issue the forge closes: leave it out.",
    `${SCREENSHOTS_BULLET} Add no paragraph.`,
  ])
})

it("writes the project's screenshots paragraph in place of the default", () => {
  const lines = renderPrepare({ 'slots/feature.screenshots.md': 'Add a **Screenshots:** paragraph.\n' })

  expect(lines.at(-1)).toBe(`${SCREENSHOTS_BULLET} Add a **Screenshots:** paragraph.`)
  expect(lines.join('\n')).not.toContain('Add no paragraph.')
})

it("leaves the screenshots out of the description of a ticket's own pull request", () => {
  const body = renderPrepare({}).join('\n')
  const ticket = body.slice(body.indexOf("- `kind: 'ticket'`"), body.indexOf("- `kind: 'feature'`"))

  expect(ticket).toContain('`body`: the template, filled.')
  expect(ticket).not.toContain('screenshots')
})
