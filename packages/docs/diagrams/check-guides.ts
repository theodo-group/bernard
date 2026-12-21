import { existsSync, globSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const REPO = join(import.meta.dirname, '..', '..', '..')

const SCOPE = [
  'README.md',
  'docs/getting-started.md',
  'docs/overlay.md',
  'docs/recipes.md',
  'docs/observability.md',
  'docs/pipeline.md',
  ...globSync('docs/{overlay,recipes,idr}/*.md', { cwd: REPO }).sort(),
]

const HOME_ROWS = ['set up', 'write an overlay', 'run a feature', 'contribute']

const ALLOWED: { page: string; heading: string }[] = []

const MAX_PAGE_LINES = 300
const MAX_OPENING_SENTENCES = 3
const MAX_PARAGRAPH_LINES = 3
const MAX_CELL_CHARS = 160
const CHARS_PER_LINE = 100

const IMAGE = /!\[([^\]]*)\]\(([^)\s]*)[^)]*\)/g
const LIST_ITEM = /^\s*([-*+]|\d+[.)])\s/
const FENCE = /^\s*(```|~~~)/

function prose(paragraph: string): string {
  return paragraph.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ')
}

function sentenceCount(paragraph: string): number {
  return prose(
    paragraph
      .replace(/`[^`]*`/g, 'Code')
      .replace(/\[([^\]]*)\]\(/g, (_, text: string) => `[${text.replace(/[.!?]/g, '')}](`),
  )
    .split(/(?<=[.!?])\s+(?=[A-Z0-9*_("'])/)
    .filter((sentence) => sentence.trim()).length
}

type Source = { text: string; repo: string }

function imageProblems(line: string, { page, repo }: { page: string; repo: string }): string[] {
  const problems: string[] = []
  for (const [, alt, target = ''] of line.matchAll(IMAGE)) {
    if (!alt?.trim()) {
      problems.push(`${page}: the image ${target} has no alt text`)
    }
    if (!/^([a-z]+:|\/)/i.test(target) && !existsSync(join(repo, dirname(page), target.split('#')[0] ?? ''))) {
      problems.push(`${page}: the image ${target} does not exist`)
    }
  }
  return problems
}

function paragraphProblem(
  paragraph: string[],
  { page, heading, allowed }: { page: string; heading: string; allowed: typeof ALLOWED },
): string | undefined {
  const isAllowed = allowed.some((entry) => entry.page === page && entry.heading === heading)
  const renderedLines = Math.max(paragraph.length, Math.ceil(prose(paragraph.join(' ')).length / CHARS_PER_LINE))
  if (renderedLines > MAX_PARAGRAPH_LINES && !isAllowed) {
    return `the paragraph under "${heading}" is ${renderedLines} lines, over ${MAX_PARAGRAPH_LINES} (rewrite it as a list or a table, or list it in ALLOWED)`
  }
  return undefined
}

const visibleText = (cell: string) =>
  cell
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replaceAll('\\|', '|')
    .trim()

function cellProblems(line: string, { page, heading }: { page: string; heading: string }): string[] {
  const cells = line
    .trim()
    .replace(/^\||(?<!\\)\|$/g, '')
    .split(/(?<!\\)\|/)
    .map(visibleText)
  return cells
    .filter((cell) => cell.length > MAX_CELL_CHARS)
    .map(
      (cell) =>
        `${page}: a cell in the row "${cells[0]?.slice(0, 40)}" under "${heading}" is ${cell.length} characters, over ${MAX_CELL_CHARS} (say it below the table)`,
    )
}

const isBlockStart = (line: string) => /^\s*(>|\||<)/.test(line) || /^\s+/.test(line) || /^\s*!\[/.test(line)

function openingParagraphProblem(opening: string | undefined): string | undefined {
  if (opening === undefined) {
    return 'no opening paragraph after the `#` heading'
  }
  const count = sentenceCount(opening)
  return count > MAX_OPENING_SENTENCES
    ? `the opening paragraph has ${count} sentences, over ${MAX_OPENING_SENTENCES}`
    : undefined
}

type PageState = {
  heading: string
  seenTitle: boolean
  pastFirstSection: boolean
  opening: string | undefined
  hasOpeningBlock: boolean
  fenced: boolean
  paragraph: string[]
}

type PageContext = Source & { page: string; allowed: typeof ALLOWED; problems: string[] }

function closeParagraph(state: PageState, { page, allowed, problems }: PageContext): void {
  if (state.paragraph.length === 0) {
    return
  }
  if (state.seenTitle && !state.pastFirstSection && state.opening === undefined) {
    state.opening = state.paragraph.join(' ')
  }
  const tooLong = paragraphProblem(state.paragraph, { page, heading: state.heading, allowed })
  if (tooLong !== undefined) {
    problems.push(`${page}: ${tooLong}`)
  }
  state.paragraph = []
}

function readHeading(
  state: PageState,
  match: { title: RegExpExecArray | null; section: RegExpExecArray | null },
): void {
  const { title, section } = match
  state.heading = (title ?? section)?.[1] ?? ''
  if (title && !state.seenTitle) {
    state.seenTitle = true
  } else if (section?.[0].startsWith('## ')) {
    state.pastFirstSection = true
  }
}

function readLine(state: PageState, { line, context }: { line: string; context: PageContext }): void {
  if (FENCE.test(line)) {
    closeParagraph(state, context)
    state.fenced = !state.fenced
    if (state.seenTitle && !state.pastFirstSection) {
      state.hasOpeningBlock = true
    }
    return
  }
  if (state.fenced) {
    return
  }
  const title = /^# (.+)/.exec(line)
  const section = /^#{2,} (.+)/.exec(line)
  if (title || section) {
    closeParagraph(state, context)
    readHeading(state, { title, section })
    return
  }
  if (!line.trim()) {
    closeParagraph(state, context)
    return
  }
  context.problems.push(...imageProblems(line, { page: context.page, repo: context.repo }))
  if (line.trimStart().startsWith('|')) {
    context.problems.push(...cellProblems(line, { page: context.page, heading: state.heading }))
  }
  const isList = LIST_ITEM.test(line)
  if (state.seenTitle && !state.pastFirstSection && (isList || /^\s*!\[/.test(line))) {
    state.hasOpeningBlock = true
  }
  if (isList || isBlockStart(line)) {
    closeParagraph(state, context)
    return
  }
  state.paragraph.push(line)
}

export function checkPage(
  page: string,
  { text, repo, allowed = ALLOWED }: Source & { allowed?: typeof ALLOWED },
): string[] {
  const problems: string[] = []
  const context = { text, repo, page, allowed, problems }
  const state: PageState = {
    heading: '',
    seenTitle: false,
    pastFirstSection: false,
    opening: undefined,
    hasOpeningBlock: false,
    fenced: false,
    paragraph: [],
  }
  for (const line of text.split('\n')) {
    readLine(state, { line, context })
  }
  closeParagraph(state, context)

  const fail = (reason: string) => problems.push(`${page}: ${reason}`)
  const lines = text.replace(/\n$/, '').split('\n').length
  if (lines > MAX_PAGE_LINES) {
    fail(`${lines} lines, over ${MAX_PAGE_LINES} (split it by topic into a folder of its name)`)
  }
  if (!state.seenTitle) {
    fail('no `#` heading')
  }
  const openingProblem = openingParagraphProblem(state.opening)
  if (openingProblem !== undefined) {
    fail(openingProblem)
  }
  if (!state.hasOpeningBlock) {
    fail('no diagram, code fence or list before the first `##`')
  }
  return problems
}

export function checkHome(page: string, { text, repo }: Source): string[] {
  const problems: string[] = []
  const section = /^## Where to start\s*$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(text)?.[1]
  if (section === undefined) {
    return [`${page}: no "Where to start" section`]
  }
  const rows = section.split('\n').filter((line) => line.trimStart().startsWith('|'))
  for (const need of HOME_ROWS) {
    const row = rows.find((line) => (line.split('|')[1] ?? '').toLowerCase().includes(need))
    if (row === undefined) {
      problems.push(`${page}: the "Where to start" table has no row to ${need}`)
      continue
    }
    const links = [...row.matchAll(/\[[^\]]*\]\(<?([^)\s>]*)>?[^)]*\)/g)].map((match) => match[1] ?? '')
    if (links.length === 0) {
      problems.push(`${page}: the "Where to start" row to ${need} has no link`)
    }
    for (const target of links) {
      const path = target.split('#')[0] ?? ''
      if (!/^([a-z]+:|#)/i.test(target) && (path === '' || !existsSync(join(repo, dirname(page), path)))) {
        problems.push(`${page}: the "Where to start" row to ${need} links to ${target}, which does not exist`)
      }
    }
  }
  return problems
}

export function checkGuides(repo: string, scope: string[] = SCOPE): string[] {
  return scope.flatMap((page) => {
    const text = readFileSync(join(repo, page), 'utf8')
    return [...checkPage(page, { text, repo }), ...(page === 'README.md' ? checkHome(page, { text, repo }) : [])]
  })
}

if (process.argv[1] === import.meta.filename) {
  const problems = checkGuides(REPO)
  if (problems.length > 0) {
    process.stderr.write(`${problems.join('\n')}\n`)
    process.exit(1)
  }
  process.stdout.write(`✓ ${SCOPE.length} guide(s) read in a skim\n`)
}
