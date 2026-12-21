import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createMarkdownRenderer } from 'vitepress'
import { describe, expect, it } from 'vitest'
import config from '../.vitepress/config.ts'

const repo = join(import.meta.dirname, '..', '..', '..')

describe('the README, rendered as the home page by the site', () => {
  it('has its "Where to start" table, linking each page to start from', async () => {
    const md = await createMarkdownRenderer(repo, config.markdown, config.base)
    const html = md.render(readFileSync(join(repo, 'README.md'), 'utf8'), {
      relativePath: 'README.md',
      path: join(repo, 'README.md'),
      cleanUrls: config.cleanUrls,
    })
    const start = html.indexOf('id="where-to-start"')
    expect(start).toBeGreaterThan(-1)
    const section = html.slice(start, html.indexOf('<h2', start + 1))
    expect(section).toContain('<table')
    for (const page of ['getting-started', 'overlay', 'demo/README', 'CONTRIBUTING']) {
      expect(section).toMatch(new RegExp(`href="[^"]*${page}[^"]*"`))
    }
  })
})
