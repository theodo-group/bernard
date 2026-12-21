import { join } from 'node:path'
import { createMarkdownRenderer } from 'vitepress'
import { describe, expect, it } from 'vitest'
import config from '../.vitepress/config.ts'
import { readTerms } from '../.vitepress/glossary.ts'

const repo = join(import.meta.dirname, '..', '..', '..')
const md = await createMarkdownRenderer(repo, config.markdown, config.base)

const render = (text: string, page = 'docs/overlay/runner.md') =>
  md.render(text, { relativePath: page, path: join(repo, page), cleanUrls: config.cleanUrls })

const linked = (html: string) =>
  [...html.matchAll(/<a [^>]*class="glossary-term"[^>]*>([^<]*)<\/a>/g)].map((match) => match[1])

describe('readTerms', () => {
  it('reads each term with the first sentence of its definition, as plain text', () => {
    const text = '# T\n\n**Step kind**:\nWhat a `step` is, see [it](x.md) and _it_. Then more.\n_Avoid_: type\n'
    expect(readTerms('docs/glossary/pipeline.md', text)).toEqual([
      {
        name: 'Step kind',
        definition: 'What a step is, see it and it.',
        page: 'docs/glossary/pipeline.md',
        id: 'step-kind',
      },
    ])
  })
  it('cuts a long sentence at a word', () => {
    const [term] = readTerms('p.md', `**Run**:\n${'word '.repeat(60)}end.\n`)
    expect(term?.definition).toMatch(/^(word )+word…$/)
    expect(term?.definition.length).toBeLessThanOrEqual(201)
  })
})

describe('the glossary tooltips', () => {
  it('links a term to its entry, with its definition', () => {
    const html = render('An overlay.')
    expect(html).toContain('href="./../glossary/factory-structure.html#overlay"')
    expect(html).toMatch(/data-definition="Everything a project adds to or changes in the core\./)
  })

  it('links the first use in each section only, whatever its case or plural', () => {
    expect(linked(render('Lanes and a lane.\n\nA lane.\n\n## Next\n\nOne lane.'))).toEqual(['Lanes', 'lane'])
  })

  it('links the longest term', () => {
    expect(linked(render('A parallel step.'))).toEqual(['parallel step'])
  })

  it('leaves headings, code, links, parts of words and everyday words alone', () => {
    expect(linked(render('## Lane\n\n`lane` [lane](coder.md) lane-like airplane, left.'))).toEqual([])
  })

  it('gives each entry of the glossary the id its links open, and links none there', () => {
    const html = render('**Skill group**:\nA folder of the overlay.', 'docs/glossary/factory-structure.md')
    expect(html).toContain('<p id="skill-group">')
    expect(linked(html)).toEqual([])
  })
})
