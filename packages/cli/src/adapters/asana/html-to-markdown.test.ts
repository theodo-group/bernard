import { describe, expect, it } from 'vitest'
import { htmlToMarkdown } from './html-to-markdown.ts'

describe('Asana HTML to Markdown', () => {
  it.each([
    { name: 'strong', html: '<body>a <strong>bold</strong> word</body>', markdown: 'a **bold** word' },
    { name: 'em', html: '<body>an <em>italic</em> word</body>', markdown: 'an *italic* word' },
    { name: 'u', html: '<body>an <u>underlined</u> word</body>', markdown: 'an <u>underlined</u> word' },
    { name: 's', html: '<body>a <s>struck</s> word</body>', markdown: 'a ~~struck~~ word' },
    { name: 'code', html: '<body>run <code>pnpm *test*</code></body>', markdown: 'run `pnpm *test*`' },
    {
      name: 'a',
      html: '<body>see <a href="https://acme.test/spec">the spec</a></body>',
      markdown: 'see [the spec](https://acme.test/spec)',
    },
    { name: 'a link with no href', html: '<body><a>anchor</a></body>', markdown: 'anchor' },
    { name: 'h1', html: '<body><h1>Goal</h1>Ship it.</body>', markdown: '# Goal\n\nShip it.' },
    { name: 'h2', html: '<body><h2>Detail</h2></body>', markdown: '## Detail' },
    { name: 'ul', html: '<body><ul><li>one</li><li>two</li></ul></body>', markdown: '- one\n- two' },
    { name: 'ol', html: '<body><ol><li>one</li><li>two</li></ol></body>', markdown: '1. one\n2. two' },
    {
      name: 'a nested list',
      html: '<body><ul><li>one<ol><li>inner</li></ol></li><li>two</li></ul></body>',
      markdown: '- one\n  1. inner\n- two',
    },
    { name: 'blockquote', html: '<body><blockquote>said\nonce</blockquote></body>', markdown: '> said\n> once' },
    {
      name: 'pre',
      html: '<body><pre>const a = 1\n\nconst b = 2</pre></body>',
      markdown: '```\nconst a = 1\n\nconst b = 2\n```',
    },
  ])('reads $name', ({ html, markdown }) => {
    expect(htmlToMarkdown(html)).toBe(markdown)
  })

  it('keeps the newlines of the text as its line breaks and paragraphs', () => {
    expect(htmlToMarkdown('<body>first line\nsecond line\n\nnext paragraph</body>')).toBe(
      'first line\nsecond line\n\nnext paragraph',
    )
  })

  it('puts a blank line between a block and the text around it', () => {
    expect(htmlToMarkdown('<body>Intro\n<ul><li>one</li></ul>After</body>')).toBe('Intro\n\n- one\n\nAfter')
  })

  it('decodes the named and numeric entities', () => {
    expect(htmlToMarkdown('<body>a &amp; b &lt;c&gt; &quot;d&quot; &#39;e&#39; &#x2713; &nbsp;f &bogus;</body>')).toBe(
      `a & b <c> "d" 'e' ✓  f &bogus;`,
    )
  })

  it('decodes the entities of an href', () => {
    expect(htmlToMarkdown('<body><a href="https://acme.test/?a=1&amp;b=2">q</a></body>')).toBe(
      '[q](https://acme.test/?a=1&b=2)',
    )
  })

  it('keeps the spaces at the ends of a mark outside it', () => {
    expect(htmlToMarkdown('<body>a<strong> bold </strong>word</body>')).toBe('a **bold** word')
  })

  it('keeps the text of an element outside the subset, and drops an image', () => {
    expect(
      htmlToMarkdown('<body><table><tr><td>cell</td></tr></table><img src="x.png"/>Text<span>more</span></body>'),
    ).toBe('cellTextmore')
  })

  it('is empty for an empty body', () => {
    expect(htmlToMarkdown('<body></body>')).toBe('')
  })
})
