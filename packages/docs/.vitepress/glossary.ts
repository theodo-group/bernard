import { readFileSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'
import type { MarkdownRenderer } from 'vitepress'

type Term = { name: string; definition: string; page: string; id: string }

// Warning: the guides also use these words in their everyday sense, where the glossary's definition would mislead.
const EVERYDAY_WORDS = new Set([
  'Actor',
  'Answer',
  'Block',
  'Cause',
  'Contest',
  'Document',
  'Follow-up',
  'Launch',
  'Left',
  'Usage',
])

const ENTRY = /^\*\*(.+?)\*\*:\n(.+)$/gm

export const termId = (name: string) =>
  name
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')

const plain = (markdown: string) =>
  markdown
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|`/g, '')
    .replace(/(^|\W)_([^_]+)_(?=\W|$)/g, '$1$2')

const MAX_DEFINITION_CHARS = 200

function firstSentence(text: string): string {
  const sentence = text.split(/(?<=\.)\s+(?=[A-Z])/)[0] ?? text
  return sentence.length > MAX_DEFINITION_CHARS
    ? `${sentence.slice(0, MAX_DEFINITION_CHARS).replace(/[\s,;:]+\S*$/, '')}…`
    : sentence
}

/** The terms of a page of the glossary, each with the first sentence of its definition, cut when it is long. */
export function readTerms(page: string, text: string): Term[] {
  return [...text.matchAll(ENTRY)].map(([, name = '', definition = '']) => ({
    name,
    definition: firstSentence(plain(definition)),
    page,
    id: termId(name),
  }))
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function matcher(terms: Term[]): RegExp {
  const names = terms.map(({ name }) => escapeRegExp(name)).sort((a, b) => b.length - a.length)
  return new RegExp(`(?<![\\w-])(${names.join('|')})s?(?![\\w-])`, 'gi')
}

const SECTION = /^h[1-3]$/

type Rule = Parameters<MarkdownRenderer['core']['ruler']['push']>[1]
type State = Parameters<Rule>[0]
type Token = State['tokens'][number]

function nameEntries(tokens: Token[]): void {
  for (const [index, token] of tokens.entries()) {
    const [open, name, , colon] = (token.children ?? []).filter(({ type, content }) => type !== 'text' || content)
    if (open?.type === 'strong_open' && name && colon?.content.startsWith(':')) {
      tokens[index - 1]?.attrSet('id', termId(name.content))
    }
  }
}

function linkTerms(state: State, terms: Term[]): void {
  const page = String(state.env.relativePath)
  const byName = new Map(terms.map((term) => [term.name.toLowerCase(), term]))
  const pattern = matcher(terms)
  const seen = new Set<Term>()

  const textToken = (content: string) => Object.assign(new state.Token('text', '', 0), { content })
  const link = (text: string, term: Term) => {
    const open = new state.Token('link_open', 'a', 1)
    open.attrSet('href', `${posix.relative(dirname(page), term.page)}#${term.id}`)
    open.attrSet('class', 'glossary-term')
    open.attrSet('data-definition', term.definition)
    return [open, textToken(text), new state.Token('link_close', 'a', -1)]
  }
  const withLinks = (text: string) => {
    const tokens: Token[] = []
    let end = 0
    for (const match of text.matchAll(pattern)) {
      const term = byName.get((match[1] ?? '').toLowerCase())
      if (term !== undefined && !seen.has(term)) {
        seen.add(term)
        tokens.push(textToken(text.slice(end, match.index)), ...link(match[0], term))
        end = match.index + match[0].length
      }
    }
    return [...tokens, textToken(text.slice(end))]
  }
  const inProse = (children: Token[]) => {
    let links = 0
    return children.flatMap((child) => {
      links += child.tag === 'a' ? child.nesting : 0
      return child.type === 'text' && links === 0 ? withLinks(child.content) : [child]
    })
  }

  for (const [index, token] of state.tokens.entries()) {
    const block = state.tokens[index - 1]
    if (token.type === 'heading_open' && SECTION.test(token.tag)) {
      seen.clear()
    }
    if (token.type === 'inline' && block?.type !== 'heading_open' && block?.type !== 'th_open') {
      token.children = inProse(token.children ?? [])
    }
  }
}

/**
 * Links the first use of each term in a section to its entry of the glossary, with the definition the theme's tooltip
 * shows. The markdown stays as GitHub reads it. On a page of the glossary, it gives each entry the id those links open.
 */
export function glossaryTooltips(md: MarkdownRenderer, { repo, pages }: { repo: string; pages: string[] }): void {
  const terms = pages
    .flatMap((page) => readTerms(page, readFileSync(join(repo, page), 'utf8')))
    .filter(({ name }) => !EVERYDAY_WORDS.has(name))

  md.core.ruler.push('glossary-tooltips', (state) => {
    if (pages.includes(String(state.env.relativePath))) {
      nameEntries(state.tokens)
    } else {
      linkTerms(state, terms)
    }
  })
}
