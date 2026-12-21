import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkGuides, checkHome, checkPage } from './check-guides.ts'

const repo = mkdtempSync(join(tmpdir(), 'guides-'))
mkdirSync(join(repo, 'docs', 'assets'), { recursive: true })
writeFileSync(join(repo, 'docs', 'assets', 'x-light.svg'), '<svg/>')

const good = [
  '# Title',
  '',
  'It gets you one thing. Then another.',
  '',
  '![A diagram](assets/x-light.svg#gh-light-mode-only)',
  '',
  '## Section',
  '',
  'Text.',
  '',
].join('\n')

const check = (text: string, page = 'docs/page.md') => checkPage(page, { text, repo })

describe('checkPage', () => {
  it('passes a page that meets the shape', () => {
    expect(check(good)).toEqual([])
  })

  it('accepts a code fence in place of the diagram', () => {
    expect(check('# T\n\nOne.\n\n```sh\nls\n```\n\n## S\n')).toEqual([])
  })

  it('accepts a list in place of the diagram', () => {
    expect(check('# T\n\nOne.\n\n- a\n- b\n\n## S\n')).toEqual([])
  })

  it('lets a page of exactly 300 lines pass, and fails one of 301', () => {
    const page = (lines: number) => `${good}${'- item\n'.repeat(lines - good.split('\n').length + 1)}`
    expect(check(page(300))).toEqual([])
    expect(check(page(301))).toEqual([
      'docs/page.md: 301 lines, over 300 (split it by topic into a folder of its name)',
    ])
  })

  it('fails a page with no # heading, naming the page', () => {
    expect(check(good.replace('# Title\n', ''))).toEqual([
      'docs/page.md: no `#` heading',
      'docs/page.md: no opening paragraph after the `#` heading',
      'docs/page.md: no diagram, code fence or list before the first `##`',
    ])
  })

  it('fails a page whose title is followed by no opening paragraph', () => {
    expect(check('# T\n\n- a\n\n## S\n')).toEqual(['docs/page.md: no opening paragraph after the `#` heading'])
  })

  it('lets a ### heading come before the list that shapes the opening', () => {
    expect(check('# T\n\nOne.\n\n### Sub\n\n- a\n')).toEqual([])
  })

  it('does not look for a remote image on disk', () => {
    expect(check(good.replace('assets/x-light.svg', 'https://example.com/x.svg'))).toEqual([])
  })

  it('counts a sentence that opens with inline code', () => {
    const text = good.replace('It gets you one thing. Then another.', 'One. Two. Three. `bernard sync` writes nothing.')
    expect(check(text)).toEqual(['docs/page.md: the opening paragraph has 4 sentences, over 3'])
  })

  it('fails an opening of four sentences', () => {
    const text = good.replace('It gets you one thing. Then another.', 'One. Two. Three. Four.')
    expect(check(text)).toEqual(['docs/page.md: the opening paragraph has 4 sentences, over 3'])
  })

  it('does not count a dot inside code or a link text as a sentence end', () => {
    const open = 'Read [step 1. Install](a.md). Then sync with `a. B`. Then run.'
    expect(check(good.replace('It gets you one thing. Then another.', open))).toEqual([])
    expect(check(good.replace('It gets you one thing. Then another.', `${open} Done.`))).toEqual([
      'docs/page.md: the opening paragraph has 4 sentences, over 3',
    ])
  })

  it('fails a page with no diagram, fence or list before the first ##', () => {
    const text = '# T\n\nOne.\n\n## S\n\n- a\n\n```sh\nls\n```\n'
    expect(check(text)).toEqual(['docs/page.md: no diagram, code fence or list before the first `##`'])
  })

  it('fails an image with empty alt text', () => {
    expect(check(good.replace('A diagram', ''))).toEqual([
      'docs/page.md: the image assets/x-light.svg#gh-light-mode-only has no alt text',
    ])
  })

  it('fails an image whose target is missing', () => {
    expect(check(good.replace('x-light', 'gone'))).toEqual([
      'docs/page.md: the image assets/gone.svg#gh-light-mode-only does not exist',
    ])
  })

  const long = `${good}\n## Long\n\n${Array.from({ length: 4 }, () => 'A line of prose.').join('\n')}\n`

  it('fails a paragraph over three lines, naming its heading', () => {
    expect(check(long)).toEqual([
      'docs/page.md: the paragraph under "Long" is 4 lines, over 3 (rewrite it as a list or a table, or list it in ALLOWED)',
    ])
  })

  it('lets a paragraph of exactly three lines pass', () => {
    const text = `${good}\n## Three\n\n${Array.from({ length: 3 }, () => 'A line of prose.').join('\n')}\n`
    expect(check(text)).toEqual([])
  })

  it('lets an allowed page and heading keep a long paragraph, and no other', () => {
    const allowed = [{ page: 'docs/page.md', heading: 'Long' }]
    expect(checkPage('docs/page.md', { text: long, repo, allowed })).toEqual([])
    expect(checkPage('docs/page.md', { text: long.replace('## Long', '## Other'), repo, allowed })).toEqual([
      expect.stringContaining('the paragraph under "Other" is 4 lines'),
    ])
    expect(checkPage('docs/other.md', { text: long, repo, allowed })).toEqual([
      expect.stringContaining('the paragraph under "Long" is 4 lines'),
    ])
  })

  it('counts a long source line as the lines it wraps to', () => {
    const text = `${good}\n## Long\n\n${'word '.repeat(150)}\n`
    expect(check(text)).toEqual([expect.stringContaining('the paragraph under "Long" is 8 lines')])
  })

  const underLong = (...blocks: string[]) => [good, '## Long', '', ...blocks, ''].join('\n')

  it('lets a long block quote pass', () => {
    expect(check(underLong(...Array.from({ length: 8 }, () => '> quoted')))).toEqual([])
  })

  it('lets a long list item pass', () => {
    expect(check(underLong('- item', ...Array.from({ length: 7 }, () => '  item')))).toEqual([])
  })

  it('lets a long code fence pass', () => {
    expect(check(underLong('```sh', ...Array.from({ length: 8 }, () => 'ls'), '```'))).toEqual([])
  })

  it('lets a table of over six rows pass', () => {
    const rows = Array.from({ length: 7 }, () => '| a | b |')
    expect(check(underLong('| h | h |', '|---|---|', ...rows))).toEqual([])
  })

  it('lets a cell of exactly 160 characters pass, and fails one of 161, naming its row and heading', () => {
    const table = (length: number) => underLong('| h | h |', '|---|---|', `| \`field\` | ${'a'.repeat(length)} |`)
    expect(check(table(160))).toEqual([])
    expect(check(table(161))).toEqual([
      'docs/page.md: a cell in the row "`field`" under "Long" is 161 characters, over 160 (say it below the table)',
    ])
  })

  it('counts the visible text of a cell: not its link targets, and an escaped pipe as one character', () => {
    const cell = `[${'a'.repeat(79)}](${'b'.repeat(100)}.md)\\|${'c'.repeat(80)}`
    expect(check(underLong('| h | h |', '|---|---|', `| x | ${cell} |`))).toEqual([])
  })

  it('lets an HTML block of over six lines pass', () => {
    expect(check(underLong('<div>', ...Array.from({ length: 6 }, () => '<p>x</p>'), '</div>'))).toEqual([])
  })

  it('counts a sentence that opens with bold or a digit', () => {
    for (const fourth of ['**Four** is bold.', '2 steps remain.']) {
      const text = good.replace('It gets you one thing. Then another.', `One. Two. Three. ${fourth}`)
      expect(check(text)).toEqual(['docs/page.md: the opening paragraph has 4 sentences, over 3'])
    }
  })
})

describe('checkGuides', () => {
  it('reads each page of the scope', () => {
    mkdirSync(join(repo, 'docs'), { recursive: true })
    writeFileSync(join(repo, 'docs', 'ok.md'), good)
    writeFileSync(join(repo, 'docs', 'bad.md'), '# T\n\nOne.\n')
    expect(checkGuides(repo, ['docs/ok.md', 'docs/bad.md'])).toEqual([
      'docs/bad.md: no diagram, code fence or list before the first `##`',
    ])
  })
})

describe('checkGuides home page', () => {
  it('holds README.md to the "Where to start" table', () => {
    mkdirSync(join(repo, 'assets'), { recursive: true })
    writeFileSync(join(repo, 'assets', 'x-light.svg'), '')
    writeFileSync(join(repo, 'README.md'), good)
    expect(checkGuides(repo, ['README.md'])).toEqual(['README.md: no "Where to start" section'])
  })

  it('does not hold another page to the table', () => {
    writeFileSync(join(repo, 'docs', 'other.md'), good)
    expect(checkGuides(repo, ['docs/other.md'])).toEqual([])
  })
})

describe('checkHome', () => {
  writeFileSync(join(repo, 'a.md'), '')
  const table = (rows: string[]) =>
    ['# T', '', '## Where to start', '', '| Need | Read |', '| --- | --- |', ...rows, '', '## Next', ''].join('\n')
  const rows = [
    '| Set up | [a](a.md) |',
    '| Write an overlay | [a](a.md#x) |',
    '| Run a feature | [a](a.md) |',
    '| Contribute | [a](a.md) |',
  ]

  it('passes a table of the four rows with links that resolve', () => {
    expect(checkHome('README.md', { text: table(rows), repo })).toEqual([])
  })

  it('reads a link with a title or an angle-bracketed target', () => {
    expect(
      checkHome('README.md', {
        text: table([...rows.slice(0, 2), '| Run a feature | [a](<a.md>) |', '| Contribute | [a](a.md "Title") |']),
        repo,
      }),
    ).toEqual([])
  })

  it('fails when the section is missing', () => {
    expect(checkHome('README.md', { text: '# T\n', repo })).toEqual(['README.md: no "Where to start" section'])
  })

  it('fails when a row is missing', () => {
    expect(checkHome('README.md', { text: table(rows.slice(0, 3)), repo })).toEqual([
      'README.md: the "Where to start" table has no row to contribute',
    ])
  })

  it('fails when a link does not resolve', () => {
    expect(checkHome('README.md', { text: table([...rows.slice(0, 3), '| Contribute | [b](b.md) |']), repo })).toEqual([
      'README.md: the "Where to start" row to contribute links to b.md, which does not exist',
    ])
  })

  it('does not look for an external or anchor link on disk', () => {
    expect(
      checkHome('README.md', {
        text: table([...rows.slice(0, 2), '| Run a feature | [x](#y) |', '| Contribute | [x](https://example.com) |']),
        repo,
      }),
    ).toEqual([])
  })

  it('fails when a link has an empty target', () => {
    expect(checkHome('README.md', { text: table([...rows.slice(0, 3), '| Contribute | [a]() |']), repo })).toEqual([
      'README.md: the "Where to start" row to contribute links to , which does not exist',
    ])
  })

  it('reads a "Where to start" section that ends the page', () => {
    const text = table(rows).replace('\n## Next\n', '')
    expect(checkHome('README.md', { text, repo })).toEqual([])
    expect(checkHome('README.md', { text: table(rows.slice(0, 3)).replace('\n## Next\n', ''), repo })).toEqual([
      'README.md: the "Where to start" table has no row to contribute',
    ])
  })

  it('fails when a row has no link', () => {
    expect(checkHome('README.md', { text: table([...rows.slice(0, 3), '| Contribute | `x` |']), repo })).toEqual([
      'README.md: the "Where to start" row to contribute has no link',
    ])
  })
})

describe('the README', () => {
  it('passes the guide check and its "Where to start" table', () => {
    const root = join(import.meta.dirname, '..', '..', '..')
    expect(checkGuides(root, ['README.md'])).toEqual([])
  })

  it('has no front matter nor Vue expression', () => {
    const text = readFileSync(join(import.meta.dirname, '..', '..', '..', 'README.md'), 'utf8')
    expect(text.startsWith('---')).toBe(false)
    expect(text).not.toContain('{{')
    expect(text).not.toMatch(/<script\b|<style\b/)
    expect(text).not.toMatch(/<[A-Z][A-Za-z]*[\s/>]/)
  })
})
