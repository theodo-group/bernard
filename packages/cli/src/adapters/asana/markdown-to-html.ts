const HEADING = /^(#{1,6}) +(.*)$/
const BULLET = /^[-*+] +(.*)$/
const ORDERED = /^(\d+)\. +(.*)$/
const FENCE = /^```([^`]*)$/
const QUOTE = /^> ?(.*)$/

export function markdownToHtml(markdown: string): string {
  return `<body>${blocksHtml(markdown.replace(/\r\n?/g, '\n').split('\n'))}</body>`
}

interface Block {
  html: string
  text: boolean
}

interface Taken {
  block?: Block
  next: number
}

function blocksHtml(lines: string[]): string {
  const blocks: Block[] = []
  let index = 0
  while (index < lines.length) {
    const taken =
      blankAt(lines, index) ??
      codeAt(lines, index) ??
      headingAt(lines, index) ??
      quoteAt(lines, index) ??
      listAt(lines, index) ??
      paragraphAt(lines, index)
    if (taken.block !== undefined) {
      blocks.push(taken.block)
    }
    index = taken.next
  }
  return blocks.map((block, at) => `${block.text && blocks[at - 1]?.text === true ? '\n\n' : ''}${block.html}`).join('')
}

const blankAt = (lines: string[], index: number): Taken | undefined =>
  (lines[index] ?? '').trim() === '' ? { next: index + 1 } : undefined

function codeAt(lines: string[], index: number): Taken | undefined {
  if (!FENCE.test(lines[index] ?? '')) {
    return undefined
  }
  const end = lines.findIndex((candidate, at) => at > index && candidate.trimEnd() === '```')
  const stop = end === -1 ? lines.length : end
  return {
    block: { html: `<pre>${escapeHtml(lines.slice(index + 1, stop).join('\n'))}</pre>`, text: false },
    next: stop + 1,
  }
}

function headingAt(lines: string[], index: number): Taken | undefined {
  const heading = HEADING.exec(lines[index] ?? '')
  if (heading === null) {
    return undefined
  }
  const tag = heading[1] === '#' ? 'h1' : 'h2'
  return { block: { html: `<${tag}>${inline(heading[2] ?? '')}</${tag}>`, text: false }, next: index + 1 }
}

function quoteAt(lines: string[], index: number): Taken | undefined {
  let next = index
  while (next < lines.length && QUOTE.test(lines[next] ?? '')) {
    next += 1
  }
  if (next === index) {
    return undefined
  }
  const inner = lines.slice(index, next).map((line) => QUOTE.exec(line)?.[1] ?? '')
  return { block: { html: `<blockquote>${blocksHtml(inner)}</blockquote>`, text: false }, next }
}

const startsParagraph = (line: string): boolean =>
  line.trim() !== '' &&
  !FENCE.test(line) &&
  !HEADING.test(line) &&
  !QUOTE.test(line) &&
  !BULLET.test(line) &&
  !ORDERED.test(line)

function paragraphAt(lines: string[], index: number): Taken {
  let next = index + 1
  while (next < lines.length && startsParagraph(lines[next] ?? '')) {
    next += 1
  }
  const html = lines
    .slice(index, next)
    .map((line) => inline(line.trim()))
    .join('\n')
  return { block: { html, text: true }, next }
}

function listAt(lines: string[], index: number): Taken | undefined {
  const ordered = ORDERED.test(lines[index] ?? '')
  if (!ordered && !BULLET.test(lines[index] ?? '')) {
    return undefined
  }
  const marker = ordered ? ORDERED : BULLET
  const tag = ordered ? 'ol' : 'ul'
  const items: string[] = []
  let next = index
  while (next < lines.length && marker.test(lines[next] ?? '')) {
    const item = itemAt(lines.slice(next), marker)
    items.push(`<li>${blocksHtml(item.body)}</li>`)
    next += item.length
  }
  return { block: { html: `<${tag}>${items.join('')}</${tag}>`, text: false }, next }
}

function itemAt(rest: string[], marker: RegExp): { body: string[]; length: number } {
  const first = rest[0] ?? ''
  const text = marker.exec(first)?.at(-1) ?? ''
  const width = first.length - text.length
  const body = [text]
  while (body.length < rest.length && /^ +\S/.test(rest[body.length] ?? '')) {
    body.push((rest[body.length] ?? '').replace(new RegExp(`^ {1,${width}}`), ''))
  }
  return { body, length: body.length }
}

const INLINE = [
  { tag: 'code', pattern: /`([^`]+)`/ },
  { tag: 'a', pattern: /(?<!!)\[([^\]]+)\]\(([^)\s]+)\)/ },
  { tag: 'u', pattern: /<u>(.+?)<\/u>/ },
  { tag: 'strong', pattern: /\*\*(?=\S)(.*?\S)\*\*/ },
  { tag: 's', pattern: /~~(?=\S)(.*?\S)~~/ },
  { tag: 'em', pattern: /\*(?=\S)([^*]*?\S)\*/ },
]

function inline(text: string): string {
  const found = INLINE.flatMap(({ tag, pattern }) => {
    const match = pattern.exec(text)
    return match === null ? [] : [{ tag, match }]
  }).sort((a, b) => a.match.index - b.match.index)[0]
  if (found === undefined) {
    return escapeHtml(text)
  }
  const { tag, match } = found
  const inner = tag === 'code' ? escapeHtml(match[1] ?? '') : inline(match[1] ?? '')
  const open = tag === 'a' ? `<a href="${escapeHtml(match[2] ?? '').replaceAll('"', '&quot;')}">` : `<${tag}>`
  return `${inline(text.slice(0, match.index))}${open}${inner}</${tag}>${inline(text.slice(match.index + match[0].length))}`
}

const escapeHtml = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
