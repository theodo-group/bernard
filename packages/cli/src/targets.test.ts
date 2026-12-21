import { matchesGlob } from 'node:path'
import { factoryConfigSchema, HarnessName } from '@bernard/contracts/config'
import type { RenderOutput } from '@bernard/render/render'
import { describe, expect, it } from 'vitest'
import { RENDERED_FOLDERS, TARGETS } from './targets.ts'

const output: RenderOutput = {
  skills: [
    {
      name: 'review',
      frontmatter: { name: 'review', description: 'Reviews.' },
      body: 'Body.\n',
      files: [{ path: 'references/checklist.md', content: 'Check.\n' }],
    },
  ],
  agents: [
    {
      name: 'review-tests',
      frontmatter: { name: 'review-tests', description: 'Reviews tests.', tools: ['read'], model: 'balanced' },
      body: 'Prompt.\n',
    },
  ],
  overrides: [],
}

describe.each(HarnessName.options)('the %s target', (harness) => {
  it('writes every file it renders in its rendered folders', () => {
    const config = factoryConfigSchema(RENDERED_FOLDERS).parse({
      harness,
      project: { name: 'Acme' },
      adapters: { forge: { type: 'github' } },
    })
    const outside = TARGETS[harness]
      .emit(output, config)
      .map(({ path }) => path)
      .filter((path) => !RENDERED_FOLDERS[harness].some((folder) => matchesGlob(path, folder)))
    expect(outside).toEqual([])
  })
})
