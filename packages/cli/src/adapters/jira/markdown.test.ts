import { describe, expect, it } from 'vitest'
import { adfToMarkdown } from './adf.ts'
import { markdownToAdf } from './markdown.ts'

const roundTrip = (markdown: string) => adfToMarkdown(markdownToAdf(markdown))

describe('Markdown to ADF', () => {
  it.each([
    ['headings and paragraphs', '# Goal\n\nShip it.\n\n### Detail\n\nMore.'],
    ['a hard break inside a paragraph', 'first line\nsecond line'],
    ['a bullet list', '- one\n- two\n- three'],
    ['an ordered list', '1. one\n2. two'],
    ['an ordered list that starts elsewhere', '3. three\n4. four'],
    ['a list item on several lines', '- one\n  continued\n- two'],
    ['a code block with its language', '```ts\nconst a = 1\n\nconst b = 2\n```'],
    ['a code block without a language', '```\nplain\n```'],
    ['a rule', 'above\n\n---\n\nbelow'],
    ['the inline marks', '**strong** and *em* and `code` and ~~strike~~'],
    ['a link', 'see [the spec](https://acme.test/spec) now'],
    ['a link with a mark in its text', '[**the spec**](https://acme.test)'],
  ])('round-trips %s', (_, markdown) => {
    expect(roundTrip(markdown)).toBe(markdown)
  })

  it('builds the document the REST API expects', () => {
    expect(markdownToAdf('## Why\n\nBecause *so*.')).toEqual({
      type: 'doc',
      version: 1,
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Why' }] },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Because ' },
            { type: 'text', text: 'so', marks: [{ type: 'em' }] },
            { type: 'text', text: '.' },
          ],
        },
      ],
    })
  })

  it('builds hard breaks, list items, list starts and code languages as nodes', () => {
    const text = (value: string) => ({ type: 'text', text: value })
    expect(markdownToAdf('first line\nsecond line').content).toEqual([
      { type: 'paragraph', content: [text('first line'), { type: 'hardBreak' }, text('second line')] },
    ])
    expect(markdownToAdf('- one\n  continued\n- two').content).toEqual([
      {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [{ type: 'paragraph', content: [text('one'), { type: 'hardBreak' }, text('continued')] }],
          },
          { type: 'listItem', content: [{ type: 'paragraph', content: [text('two')] }] },
        ],
      },
    ])
    expect(markdownToAdf('3. three').content).toEqual([
      {
        type: 'orderedList',
        attrs: { order: 3 },
        content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [text('three')] }] }],
      },
    ])
    expect(markdownToAdf('```ts\nconst a = 1\n```').content).toEqual([
      { type: 'codeBlock', attrs: { language: 'ts' }, content: [text('const a = 1')] },
    ])
  })

  it('is an empty document for no Markdown', () => {
    expect(markdownToAdf('')).toEqual({ type: 'doc', version: 1, content: [] })
  })

  it('keeps a line starting with an inline triple-backtick span as a paragraph', () => {
    const doc = markdownToAdf('```pnpm demo:replay``` runs it\n\n# Next')
    expect(doc.content.map((node: { type: string }) => node.type)).toEqual(['paragraph', 'heading'])
  })

  it('reads an unclosed code block to the end', () => {
    expect(roundTrip('```\nopen')).toBe('```\nopen\n```')
  })

  it('makes a code block without content', () => {
    expect(markdownToAdf('```\n```').content).toEqual([{ type: 'codeBlock' }])
  })

  it('makes a paragraph of the text of a construct it does not know', () => {
    expect(markdownToAdf('> quoted words').content).toEqual([
      { type: 'paragraph', content: [{ type: 'text', text: '> quoted words' }] },
    ])
    expect(roundTrip('> quoted words\n\n| a | b |')).toBe('> quoted words\n\n| a | b |')
  })

  it('ends a paragraph where a list starts on the next line', () => {
    expect(markdownToAdf('Scope:\n- one').content.map((node) => node.type)).toEqual(['paragraph', 'bulletList'])
    expect(markdownToAdf('Scope:\n1. one').content.map((node) => node.type)).toEqual(['paragraph', 'orderedList'])
  })

  it('ends a paragraph where a heading, a fence or a rule starts on the next line', () => {
    expect(markdownToAdf('text\n## Title').content.map((node) => node.type)).toEqual(['paragraph', 'heading'])
    expect(markdownToAdf('text\n```\ncode\n```').content.map((node) => node.type)).toEqual(['paragraph', 'codeBlock'])
    expect(markdownToAdf('text\n---').content.map((node) => node.type)).toEqual(['paragraph', 'rule'])
  })

  it('ends a list at a line that is not an item', () => {
    expect(markdownToAdf('- one\nafter').content.map((node) => node.type)).toEqual(['bulletList', 'paragraph'])
  })

  it.each(['**`foo`**', '*`foo`*', '~~`foo`~~'])('keeps only the code mark on a code span inside %s', (wrapped) => {
    expect(markdownToAdf(wrapped).content).toEqual([
      { type: 'paragraph', content: [{ type: 'text', text: 'foo', marks: [{ type: 'code' }] }] },
    ])
  })

  it('keeps the link mark on a code span inside a link', () => {
    expect(markdownToAdf('[`foo`](http://x.y)').content).toEqual([
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'foo', marks: [{ type: 'code' }, { type: 'link', attrs: { href: 'http://x.y' } }] },
        ],
      },
    ])
  })

  it('leaves asterisks around whitespace as text', () => {
    expect(markdownToAdf('2 * 3 * 4 and packages/* here').content).toEqual([
      { type: 'paragraph', content: [{ type: 'text', text: '2 * 3 * 4 and packages/* here' }] },
    ])
    expect(markdownToAdf('x ** 2 ** 3 and ~~ a ~~').content).toEqual([
      { type: 'paragraph', content: [{ type: 'text', text: 'x ** 2 ** 3 and ~~ a ~~' }] },
    ])
  })
})
