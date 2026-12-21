// Atlassian Document Format, the JSON of a Jira Cloud description, to Markdown. A node it does not know renders its
// children, so no text is lost.

interface AdfNode {
  type: string
  text?: string
  content?: AdfNode[]
  attrs?: Record<string, unknown>
  marks?: { type: string; attrs?: Record<string, unknown> }[]
}

/** The Markdown of an ADF document. Empty for a missing description. */
export function adfToMarkdown(doc: unknown): string {
  if (!isNode(doc)) {
    return ''
  }
  return blocks([doc]).trim()
}

function isNode(value: unknown): value is AdfNode {
  return typeof value === 'object' && value !== null && 'type' in value && typeof value.type === 'string'
}

const children = (node: AdfNode): AdfNode[] => (node.content ?? []).filter(isNode)
const attr = (node: AdfNode, name: string): string => {
  const value = node.attrs?.[name]
  return typeof value === 'string' || typeof value === 'number' ? String(value) : ''
}

/** The blocks of nodes, each followed by a blank line. */
function blocks(nodes: AdfNode[]): string {
  return blockList(nodes)
    .map((markdown) => `${markdown}\n\n`)
    .join('')
}

/** The Markdown of each block of nodes, a run of inline nodes among them making one paragraph. */
function blockList(nodes: AdfNode[]): string[] {
  const runs: AdfNode[][] = []
  for (const node of nodes) {
    const last = runs.at(-1)
    if (last !== undefined && isInline(node) && last.every(isInline)) {
      last.push(node)
    } else {
      runs.push([node])
    }
  }
  return runs.flatMap((run) => (run.every(isInline) ? [inline(run)] : run.flatMap(block)))
}

/**
 * The Markdown of each block a node makes, without the blank line after it: one for most nodes, those of its
 * children for `doc` and for a node it does not know.
 */
function block(node: AdfNode): string[] {
  switch (node.type) {
    case 'paragraph':
      return [inline(children(node))]
    case 'heading':
      return [`${'#'.repeat(Number(attr(node, 'level')) || 1)} ${inline(children(node))}`]
    case 'bulletList':
      return [list(node, () => '- ')]
    case 'orderedList': {
      const start = Number(attr(node, 'order')) || 1
      return [list(node, (index) => `${start + index}. `)]
    }
    case 'codeBlock':
      return [
        `\`\`\`${attr(node, 'language')}\n${children(node)
          .map((child) => child.text ?? '')
          .join('')}\n\`\`\``,
      ]
    case 'blockquote':
    case 'panel':
      return [quote(blocks(children(node)).trim())]
    case 'rule':
      return ['---']
    case 'table':
      return [table(node)]
    default:
      // `doc`, and a node it does not know: its children.
      return blockList(children(node))
  }
}

const INLINE = new Set(['text', 'hardBreak', 'mention', 'emoji', 'inlineCard'])
const isInline = (node: AdfNode) => INLINE.has(node.type)

/**
 * The items of a list, each marked by `marker`, their blocks on lines of their own, indented under the marker. A
 * code block keeps its blank lines.
 */
function list(node: AdfNode, marker: (index: number) => string): string {
  return children(node)
    .map((child, index) => {
      const prefix = marker(index)
      const body = blockList(child.type === 'listItem' ? children(child) : [child])
        .map((markdown) => markdown.trim())
        .join('\n')
      return `${prefix}${body.replace(/\n/g, `\n${' '.repeat(prefix.length)}`)}`
    })
    .join('\n')
}

function quote(text: string): string {
  return text
    .split('\n')
    .map((line) => (line === '' ? '>' : `> ${line}`))
    .join('\n')
}

/** A GitHub-flavoured table: its first row is the header. */
function table(node: AdfNode): string {
  const rows = children(node).map((row) =>
    children(row).map((cell) => blocks(children(cell)).trim().replace(/\n+/g, ' ').replace(/\|/g, '\\|')),
  )
  const [header = [], ...body] = rows
  const width = Math.max(...rows.map((row) => row.length))
  const line = (cells: string[]) => `| ${Array.from({ length: width }, (_, index) => cells[index] ?? '').join(' | ')} |`
  return [line(header), line(Array.from({ length: width }, () => '---')), ...body.map(line)].join('\n')
}

function inline(nodes: AdfNode[]): string {
  return nodes.map(inlineNode).join('')
}

function inlineNode(node: AdfNode): string {
  switch (node.type) {
    case 'text':
      return (node.marks ?? []).reduce(withMark, node.text ?? '')
    case 'hardBreak':
      return '\n'
    case 'mention':
      return attr(node, 'text') || `@${attr(node, 'id')}`
    case 'emoji':
      return attr(node, 'text') || attr(node, 'shortName')
    case 'inlineCard':
      return `<${attr(node, 'url')}>`
    default:
      return inline(children(node)) || attr(node, 'text')
  }
}

function withMark(text: string, mark: { type: string; attrs?: Record<string, unknown> }): string {
  if (mark.type === 'strong') {
    return `**${text}**`
  }
  if (mark.type === 'em') {
    return `*${text}*`
  }
  if (mark.type === 'code') {
    return `\`${text}\``
  }
  if (mark.type === 'strike') {
    return `~~${text}~~`
  }
  if (mark.type === 'link') {
    const href = mark.attrs?.href
    return typeof href === 'string' ? `[${text}](${href})` : text
  }
  return text
}
