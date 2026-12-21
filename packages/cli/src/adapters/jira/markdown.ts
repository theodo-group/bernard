// Markdown to Atlassian Document Format, the JSON of a Jira Cloud description: the inverse of `adf.ts` for what it
// renders. A construct it does not know becomes a paragraph of its text, so no text is lost.

interface Mark {
  type: string
  attrs?: Record<string, unknown>
}

interface AdfNode {
  type: string
  text?: string
  content?: AdfNode[]
  attrs?: Record<string, unknown>
  marks?: Mark[]
}

const HEADING = /^(#{1,6}) +(.*)$/
const RULE = /^(?:---+|\*\*\*+|___+)$/
const BULLET = /^[-*+] +(.*)$/
const ORDERED = /^(\d+)\. +(.*)$/
const FENCE = /^```([^`]*)$/

/** The ADF document of some Markdown. */
export function markdownToAdf(markdown: string): { type: 'doc'; version: 1; content: AdfNode[] } {
  return { type: 'doc', version: 1, content: blocks(markdown.replace(/\r\n?/g, '\n').split('\n')) }
}

/** A block of lines: the node it makes, none for blank lines, and the index of the line after it. */
interface Taken {
  node?: AdfNode
  next: number
}

function blocks(lines: string[]): AdfNode[] {
  const nodes: AdfNode[] = []
  let index = 0
  while (index < lines.length) {
    const taken =
      blankAt(lines, index) ??
      codeAt(lines, index) ??
      headingAt(lines, index) ??
      ruleAt(lines, index) ??
      listAt(lines, index) ??
      paragraphAt(lines, index)
    if (taken.node !== undefined) {
      nodes.push(taken.node)
    }
    index = taken.next
  }
  return nodes
}

const blankAt = (lines: string[], index: number): Taken | undefined =>
  (lines[index] ?? '').trim() === '' ? { next: index + 1 } : undefined

/** A fenced code block, which an unclosed fence extends to the last line. */
function codeAt(lines: string[], index: number): Taken | undefined {
  const fence = FENCE.exec(lines[index] ?? '')
  if (fence === null) {
    return undefined
  }
  const end = lines.findIndex((candidate, at) => at > index && candidate.trimEnd() === '```')
  const stop = end === -1 ? lines.length : end
  const code = lines.slice(index + 1, stop).join('\n')
  const language = (fence[1] ?? '').trim()
  const node: AdfNode = {
    type: 'codeBlock',
    ...(language !== '' && { attrs: { language } }),
    ...(code !== '' && { content: [{ type: 'text', text: code }] }),
  }
  return { node, next: stop + 1 }
}

function headingAt(lines: string[], index: number): Taken | undefined {
  const heading = HEADING.exec(lines[index] ?? '')
  if (heading === null) {
    return undefined
  }
  return {
    node: { type: 'heading', attrs: { level: heading[1]?.length }, content: inline(heading[2] ?? '') },
    next: index + 1,
  }
}

const ruleAt = (lines: string[], index: number): Taken | undefined =>
  RULE.test((lines[index] ?? '').trim()) ? { node: { type: 'rule' }, next: index + 1 } : undefined

const startsParagraph = (line: string): boolean =>
  line.trim() !== '' &&
  !FENCE.test(line) &&
  !HEADING.test(line) &&
  !RULE.test(line.trim()) &&
  !BULLET.test(line) &&
  !ORDERED.test(line)

/** The lines up to the next block, joined by hard breaks. */
function paragraphAt(lines: string[], index: number): Taken {
  let next = index + 1
  while (next < lines.length && startsParagraph(lines[next] ?? '')) {
    next += 1
  }
  return { node: { type: 'paragraph', content: lines.slice(index, next).flatMap(paragraphLine) }, next }
}

/** A line of a paragraph, after a hard break unless it is the first: the caller joins them. */
function paragraphLine(line: string, position: number): AdfNode[] {
  return [...(position === 0 ? [] : [{ type: 'hardBreak' }]), ...inline(line.trim())]
}

/** The list that starts at `index`. An item takes the lines indented under its marker. */
function listAt(lines: string[], index: number): Taken | undefined {
  const first = ORDERED.exec(lines[index] ?? '')
  const ordered = first !== null
  if (!ordered && !BULLET.test(lines[index] ?? '')) {
    return undefined
  }
  const marker = ordered ? ORDERED : BULLET
  const items: AdfNode[] = []
  let next = index
  while (next < lines.length && marker.test(lines[next] ?? '')) {
    const item = itemAt(lines.slice(next), marker)
    items.push(item.node)
    next += item.length
  }
  const start = Number(first?.[1] ?? 1)
  return {
    node: {
      type: ordered ? 'orderedList' : 'bulletList',
      ...(start !== 1 && { attrs: { order: start } }),
      content: items,
    },
    next,
  }
}

/** The item that starts `rest`, and the number of lines it takes. */
function itemAt(rest: string[], marker: RegExp): { node: AdfNode; length: number } {
  const match = marker.exec(rest[0] ?? '')
  const body = [match?.[match.length - 1] ?? '']
  let length = 1
  while (length < rest.length && /^ +\S/.test(rest[length] ?? '')) {
    body.push((rest[length] ?? '').trim())
    length += 1
  }
  return { node: { type: 'listItem', content: [{ type: 'paragraph', content: body.flatMap(paragraphLine) }] }, length }
}

const INLINE = [
  { mark: (): Mark => ({ type: 'code' }), pattern: /`([^`]+)`/ },
  {
    mark: (match: RegExpExecArray): Mark => ({ type: 'link', attrs: { href: match[2] } }),
    pattern: /\[([^\]]+)\]\(([^)\s]+)\)/,
  },
  { mark: (): Mark => ({ type: 'strong' }), pattern: /\*\*(?=\S)(.*?\S)\*\*/ },
  { mark: (): Mark => ({ type: 'strike' }), pattern: /~~(?=\S)(.*?\S)~~/ },
  { mark: (): Mark => ({ type: 'em' }), pattern: /\*(?=\S)([^*]*?\S)\*/ },
]

/** The text nodes of a run of inline Markdown. A mark found inside another goes first: it is applied first. */
function inline(text: string, outer: Mark[] = []): AdfNode[] {
  const found = INLINE.flatMap(({ mark, pattern }) => {
    const match = pattern.exec(text)
    return match === null ? [] : [{ match, mark: mark(match) }]
  }).sort((a, b) => a.match.index - b.match.index)[0]
  if (found === undefined) {
    return text === '' ? [] : [plain(text, outer)]
  }
  const { match, mark } = found
  const inner =
    mark.type === 'code'
      ? [plain(match[1] ?? '', [mark, ...outer.filter((outerMark) => outerMark.type === 'link')])]
      : inline(match[1] ?? '', [mark, ...outer])
  return [
    ...inline(text.slice(0, match.index), outer),
    ...inner,
    ...inline(text.slice(match.index + match[0].length), outer),
  ]
}

const plain = (text: string, marks: Mark[]): AdfNode => ({ type: 'text', text, ...(marks.length > 0 && { marks }) })
