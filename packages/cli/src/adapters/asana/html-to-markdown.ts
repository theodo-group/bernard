interface Element {
  tag: string
  href: string | undefined
  children: HtmlNode[]
}

type HtmlNode = string | Element

const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*)>/g
const HREF = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i
const ENTITY = /&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
const VOID = new Set(['br', 'hr', 'img'])
const BLOCKS = new Set(['h1', 'h2', 'pre', 'blockquote', 'ul', 'ol'])
const MARKS = new Set(['strong', 'em', 'u', 's', 'code', 'a'])

export function htmlToMarkdown(html: string): string {
  return blocksOf(parse(html))
}

function parse(html: string): HtmlNode[] {
  const root: Element = { tag: 'body', href: undefined, children: [] }
  const open: Element[] = [root]
  let last = 0
  for (const match of html.matchAll(TAG)) {
    const current = open.at(-1) ?? root
    if (match.index > last) {
      current.children.push(decode(html.slice(last, match.index)))
    }
    last = match.index + match[0].length
    const [, closing, name = '', attributes = ''] = match
    if (closing === '/') {
      close(open, name.toLowerCase())
    } else {
      openTag(open, { tag: name.toLowerCase(), attributes })
    }
  }
  if (last < html.length) {
    ;(open.at(-1) ?? root).children.push(decode(html.slice(last)))
  }
  return root.children
}

function close(open: Element[], tag: string): void {
  const at = open.findLastIndex((element) => element.tag === tag)
  if (at > 0) {
    open.length = at
  }
}

function openTag(open: Element[], { tag, attributes }: { tag: string; attributes: string }): void {
  const current = open.at(-1)
  if (tag === 'br') {
    current?.children.push('\n')
  } else if (!VOID.has(tag) && !attributes.endsWith('/')) {
    const element: Element = { tag, href: hrefOf(attributes), children: [] }
    current?.children.push(element)
    open.push(element)
  }
}

function hrefOf(attributes: string): string | undefined {
  const match = HREF.exec(attributes)
  return match === null ? undefined : decode(match[1] ?? match[2] ?? match[3] ?? '')
}

function decode(text: string): string {
  return text.replace(ENTITY, (whole, name: string) => {
    if (name.startsWith('#')) {
      const code = name[1]?.toLowerCase() === 'x' ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1))
      return code <= 0x10ffff ? String.fromCodePoint(code) : whole
    }
    return NAMED[name.toLowerCase()] ?? whole
  })
}

const flat = (nodes: HtmlNode[]): HtmlNode[] =>
  nodes.flatMap((node) =>
    typeof node === 'string' || BLOCKS.has(node.tag) || MARKS.has(node.tag) || node.tag === 'li'
      ? [node]
      : flat(node.children),
  )

const isBlock = (node: HtmlNode): node is Element => typeof node !== 'string' && BLOCKS.has(node.tag)

const trimLines = (text: string): string => text.replace(/^\n+|\n+$/g, '')

function blocksOf(nodes: HtmlNode[]): string {
  const chunks: string[] = []
  let text = ''
  const flush = () => {
    if (text.trim() !== '') {
      chunks.push(trimLines(text))
    }
    text = ''
  }
  for (const node of flat(nodes)) {
    if (isBlock(node)) {
      flush()
      chunks.push(blockOf(node))
    } else {
      text += inlineOf([node])
    }
  }
  flush()
  return chunks.join('\n\n')
}

function blockOf(element: Element): string {
  switch (element.tag) {
    case 'h1':
      return `# ${inlineOf(element.children).replaceAll('\n', ' ').trim()}`
    case 'h2':
      return `## ${inlineOf(element.children).replaceAll('\n', ' ').trim()}`
    case 'pre':
      return `\`\`\`\n${textOf(element.children).replace(/\n$/, '')}\n\`\`\``
    case 'blockquote':
      return blocksOf(element.children)
        .split('\n')
        .map((line) => (line === '' ? '>' : `> ${line}`))
        .join('\n')
    default:
      return listOf(element)
  }
}

function listOf(list: Element): string {
  const items = flat(list.children).filter((node): node is Element => typeof node !== 'string' && node.tag === 'li')
  return items
    .map((item, index) => {
      const marker = list.tag === 'ol' ? `${index + 1}.` : '-'
      const indent = ' '.repeat(marker.length + 1)
      const children = flat(item.children)
      const [head = '', ...rest] = trimLines(inlineOf(children.filter((child) => !isBlock(child)))).split('\n')
      const nested = children.filter(isBlock).flatMap((child) => blockOf(child).split('\n'))
      return [`${marker} ${head}`, ...[...rest, ...nested].map((line) => (line === '' ? '' : `${indent}${line}`))].join(
        '\n',
      )
    })
    .join('\n')
}

function inlineOf(nodes: HtmlNode[]): string {
  return nodes
    .map((node) => {
      if (typeof node === 'string') {
        return node
      }
      const inner = inlineOf(node.children)
      switch (node.tag) {
        case 'strong':
          return wrap('**', inner)
        case 'em':
          return wrap('*', inner)
        case 's':
          return wrap('~~', inner)
        case 'u':
          return `<u>${inner}</u>`
        case 'code':
          return `\`${textOf(node.children)}\``
        case 'a':
          return node.href === undefined ? inner : `[${inner}](${node.href})`
        default:
          return inner
      }
    })
    .join('')
}

// A mark around a text: the spaces at its ends stay outside, where Markdown expects them.
function wrap(mark: string, inner: string): string {
  const [, lead = '', core = '', trail = ''] = /^(\s*)(.*?)(\s*)$/s.exec(inner) ?? []
  return core === '' ? inner : `${lead}${mark}${core}${mark}${trail}`
}

const textOf = (nodes: HtmlNode[]): string =>
  nodes.map((node) => (typeof node === 'string' ? node : textOf(node.children))).join('')
