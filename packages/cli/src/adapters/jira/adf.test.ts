import { describe, expect, it } from 'vitest'
import { adfToMarkdown } from './adf.ts'

const text = (value: string, ...marks: { type: string; attrs?: Record<string, unknown> }[]) => ({
  type: 'text',
  text: value,
  ...(marks.length > 0 && { marks }),
})
const paragraph = (...content: unknown[]) => ({ type: 'paragraph', content })
const doc = (...content: unknown[]) => ({ type: 'doc', version: 1, content })
const item = (...content: unknown[]) => ({ type: 'listItem', content })

describe('ADF to Markdown', () => {
  it('is empty for a missing description', () => {
    expect(adfToMarkdown(null)).toBe('')
  })

  it('converts headings and paragraphs, a blank line between blocks', () => {
    expect(
      adfToMarkdown(doc({ type: 'heading', attrs: { level: 2 }, content: [text('Why')] }, paragraph(text('Because.')))),
    ).toBe('## Why\n\nBecause.')
  })

  it.each([
    ['strong', '**bold**'],
    ['em', '*bold*'],
    ['code', '`bold`'],
    ['strike', '~~bold~~'],
  ])('converts the %s mark', (mark, markdown) => {
    expect(adfToMarkdown(doc(paragraph(text('bold', { type: mark }))))).toBe(markdown)
  })

  it('converts a link, and a hard break', () => {
    expect(
      adfToMarkdown(
        doc(
          paragraph(
            text('the spec', { type: 'link', attrs: { href: 'https://acme.test' } }),
            { type: 'hardBreak' },
            text('next'),
          ),
        ),
      ),
    ).toBe('[the spec](https://acme.test)\nnext')
  })

  it('converts bullet and ordered lists, nested ones indented', () => {
    const nested = { type: 'bulletList', content: [item(paragraph(text('inner')))] }
    expect(
      adfToMarkdown(
        doc(
          { type: 'bulletList', content: [item(paragraph(text('one')), nested), item(paragraph(text('two')))] },
          { type: 'orderedList', attrs: { order: 3 }, content: [item(paragraph(text('three')))] },
        ),
      ),
    ).toBe('- one\n  - inner\n- two\n\n3. three')
  })

  it('numbers an ordered list without a start from 1', () => {
    expect(adfToMarkdown(doc({ type: 'orderedList', content: [item(paragraph(text('one')))] }))).toBe('1. one')
  })

  it('converts a code block with its language, a quote, a panel and a rule', () => {
    expect(
      adfToMarkdown(
        doc(
          { type: 'codeBlock', attrs: { language: 'sql' }, content: [text('select 1;')] },
          { type: 'blockquote', content: [paragraph(text('quoted'))] },
          { type: 'panel', attrs: { panelType: 'info' }, content: [paragraph(text('note'))] },
          { type: 'rule' },
        ),
      ),
    ).toBe('```sql\nselect 1;\n```\n\n> quoted\n\n> note\n\n---')
  })

  it('converts a table to GitHub-flavoured Markdown, its first row the header', () => {
    const cell = (value: string) => ({ type: 'tableCell', content: [paragraph(text(value))] })
    const row = (...cells: unknown[]) => ({ type: 'tableRow', content: cells })
    expect(
      adfToMarkdown(doc({ type: 'table', content: [row(cell('Field'), cell('Type')), row(cell('a|b'), cell('int'))] })),
    ).toBe('| Field | Type |\n| --- | --- |\n| a\\|b | int |')
  })

  it('converts mentions, emojis and inline cards', () => {
    expect(
      adfToMarkdown(
        doc(
          paragraph(
            { type: 'mention', attrs: { id: '42', text: '@Ada' } },
            text(' '),
            { type: 'emoji', attrs: { shortName: ':tada:', text: '🎉' } },
            text(' '),
            { type: 'inlineCard', attrs: { url: 'https://acme.test/1' } },
          ),
        ),
      ),
    ).toBe('@Ada 🎉 <https://acme.test/1>')
  })

  it('keeps the blank lines of a code block in a list item', () => {
    const code = { type: 'codeBlock', attrs: { language: 'python' }, content: [text('def f():\n\n    return 1')] }
    expect(adfToMarkdown(doc({ type: 'bulletList', content: [item(paragraph(text('one')), code)] }))).toBe(
      '- one\n  ```python\n  def f():\n  \n      return 1\n  ```',
    )
  })

  it.each([
    {
      title: 'a mention without its text, by its id',
      node: paragraph({ type: 'mention', attrs: { id: '42' } }),
      markdown: '@42',
    },
    {
      title: 'an emoji without its text, by its short name',
      node: paragraph({ type: 'emoji', attrs: { shortName: ':tada:' } }),
      markdown: ':tada:',
    },
    {
      title: 'a link without an href, as its text',
      node: paragraph(text('the spec', { type: 'link', attrs: {} })),
      markdown: 'the spec',
    },
    {
      title: 'a mark it does not know, as its text',
      node: paragraph(text('underlined', { type: 'underline' })),
      markdown: 'underlined',
    },
    {
      title: 'a quote of two paragraphs, a bare `>` between them',
      node: { type: 'blockquote', content: [paragraph(text('one')), paragraph(text('two'))] },
      markdown: '> one\n>\n> two',
    },
    {
      title: 'a heading without a level, as a first-level one',
      node: { type: 'heading', content: [text('Why')] },
      markdown: '# Why',
    },
  ])('converts $title', ({ node, markdown }) => {
    expect(adfToMarkdown(doc(node))).toBe(markdown)
  })

  it('renders the inline children of a node it does not know as a paragraph of their own', () => {
    expect(adfToMarkdown(doc({ type: 'expand', content: [text('a'), text('b'), paragraph(text('c'))] }))).toBe(
      'ab\n\nc',
    )
  })

  it('renders the children of a node it does not know, so no text is lost', () => {
    expect(
      adfToMarkdown(doc({ type: 'expand', attrs: { title: 'More' }, content: [paragraph(text('hidden detail'))] })),
    ).toBe('hidden detail')
  })
})
