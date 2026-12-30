import { join } from 'node:path'
import { createMarkdownRenderer } from 'vitepress'
import { describe, expect, it } from 'vitest'
import config from '../.vitepress/config.ts'
import { indexedTerm, searchedHtml } from '../.vitepress/search.ts'

const repo = join(import.meta.dirname, '..', '..', '..')
const label = () => '0045 · Named pipelines'

// WARNING: VitePress keeps the first renderer it creates and ignores the options of the next ones, and the files of a worker share it: each file creates it with the site's config.
const render = async (text: string) =>
  (await createMarkdownRenderer(repo, config.markdown, config.base)).render(text, { relativePath: 'docs/page.md' })

describe('what the search indexes of a page', () => {
  it('is only the number and the title of an ADR', async () => {
    const html = await render('# Named pipelines\n\nThe context.\n\n## Decision\n\nThe decision.\n')
    const indexed = searchedHtml(html, { file: 'docs/adr/0045-named-pipelines.md', label })
    expect(indexed).toMatch(/^<h1[^>]*>0045 · Named pipelines <a [^>]*href="#named-pipelines"[\s\S]*<\/h1>\n$/)
  })

  it('is the whole of any other page', async () => {
    const html = await render('# Pipelines\n\nThe text.\n')
    expect(searchedHtml(html, { file: 'docs/overlay/pipeline.md', label })).toBe(html)
  })

  it('fails on an ADR with no title', async () => {
    const html = await render('The text.\n')
    expect(() => searchedHtml(html, { file: 'docs/adr/0001-x.md', label })).toThrow(
      'docs/adr/0001-x.md: no `#` heading',
    )
  })
})

describe('a term of the search', () => {
  it('is left out when it is a common word, in any case', () => {
    expect(['the', 'The', 'with'].map(indexedTerm)).toEqual([null, null, null])
  })

  it('is kept in lower case otherwise, even when a common word holds it', () => {
    expect(['Pipeline', 'he', '0045'].map(indexedTerm)).toEqual(['pipeline', 'he', '0045'])
  })

  it('is read the same by the browser, which gets the source of the function alone', () => {
    const inBrowser: typeof indexedTerm = new Function(`return ${indexedTerm.toString()}`)()
    expect(['the', 'Pipeline'].map(inBrowser)).toEqual([null, 'pipeline'])
  })
})
