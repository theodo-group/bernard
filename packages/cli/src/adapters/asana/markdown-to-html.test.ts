import { describe, expect, it } from 'vitest'
import { htmlToMarkdown } from './html-to-markdown.ts'
import { markdownToHtml } from './markdown-to-html.ts'

describe('Markdown to Asana HTML', () => {
  it.each([
    { name: 'strong', markdown: 'a **bold** word', html: '<body>a <strong>bold</strong> word</body>' },
    { name: 'em', markdown: 'an *italic* word', html: '<body>an <em>italic</em> word</body>' },
    { name: 'u', markdown: 'an <u>underlined</u> word', html: '<body>an <u>underlined</u> word</body>' },
    { name: 's', markdown: 'a ~~struck~~ word', html: '<body>a <s>struck</s> word</body>' },
    { name: 'code', markdown: 'run `a < b`', html: '<body>run <code>a &lt; b</code></body>' },
    {
      name: 'a',
      markdown: 'see [the spec](https://acme.test/spec)',
      html: '<body>see <a href="https://acme.test/spec">the spec</a></body>',
    },
    { name: 'h1', markdown: '# Goal', html: '<body><h1>Goal</h1></body>' },
    { name: 'h2', markdown: '## Detail', html: '<body><h2>Detail</h2></body>' },
    { name: 'ul', markdown: '- one\n- two', html: '<body><ul><li>one</li><li>two</li></ul></body>' },
    { name: 'ol', markdown: '1. one\n2. two', html: '<body><ol><li>one</li><li>two</li></ol></body>' },
    {
      name: 'a nested list',
      markdown: '- one\n  1. inner\n- two',
      html: '<body><ul><li>one<ol><li>inner</li></ol></li><li>two</li></ul></body>',
    },
    { name: 'blockquote', markdown: '> said\n> once', html: '<body><blockquote>said\nonce</blockquote></body>' },
    {
      name: 'pre',
      markdown: '```ts\nconst a = 1\n\nconst b = 2\n```',
      html: '<body><pre>const a = 1\n\nconst b = 2</pre></body>',
    },
  ])('writes $name', ({ markdown, html }) => {
    expect(markdownToHtml(markdown)).toBe(html)
  })

  it('writes line breaks as newlines and paragraphs a blank line apart', () => {
    expect(markdownToHtml('first line\nsecond line\n\nnext paragraph')).toBe(
      '<body>first line\nsecond line\n\nnext paragraph</body>',
    )
  })

  it('escapes &, < and >', () => {
    expect(markdownToHtml('a & b <script> c')).toBe('<body>a &amp; b &lt;script&gt; c</body>')
  })

  it('escapes a quote in an href', () => {
    expect(markdownToHtml('[q](https://acme.test/"x)')).toBe('<body><a href="https://acme.test/&quot;x">q</a></body>')
  })

  it.each([
    ['###', '### Deep'],
    ['######', '###### Deepest'],
  ])('writes a %s heading as a second level one', (_, markdown) => {
    expect(markdownToHtml(markdown)).toBe(`<body><h2>${markdown.replace(/^#+ /, '')}</h2></body>`)
  })

  it('writes a table as its text', () => {
    expect(markdownToHtml('| a | b |\n| - | - |\n| 1 | 2 |')).toBe('<body>| a | b |\n| - | - |\n| 1 | 2 |</body>')
  })

  it('writes an image as its text', () => {
    expect(markdownToHtml('see ![a diagram](https://acme.test/d.png)')).toBe(
      '<body>see ![a diagram](https://acme.test/d.png)</body>',
    )
  })

  it('writes a block right after the text before it', () => {
    expect(markdownToHtml('Intro\n\n- one\n\nAfter')).toBe('<body>Intro<ul><li>one</li></ul>After</body>')
  })

  it('is an empty body for no Markdown', () => {
    expect(markdownToHtml('')).toBe('<body></body>')
  })

  it.each([
    ['headings and paragraphs', '# Goal\n\nShip it.\n\n## Detail\n\nMore.'],
    ['the inline marks', '**strong** and *em* and <u>u</u> and ~~s~~ and `code`'],
    ['a link with a mark in its text', '[**the spec**](https://acme.test)'],
    ['a nested list', '- one\n  - inner\n- two'],
    ['a quote', '> said\n> once'],
    ['a code block', '```\nconst a = 1\n```'],
    ['escaped characters', 'a & b < c > d'],
  ])('round-trips %s', (_, markdown) => {
    expect(htmlToMarkdown(markdownToHtml(markdown))).toBe(markdown)
  })
})
