import type { PairedLine } from '@bernard/telemetry/log-line'

export interface LogFilter {
  query: string
  /** The kinds shown, a tool by its name. None shows every line. */
  kinds: string[]
}

export const NO_FILTER: LogFilter = { query: '', kinds: [] }

export const TEXT = 'text'
export const FAILED = 'failed'
export const SUBAGENTS = 'subagents'

const isFailed = (line: PairedLine) =>
  (line.kind === 'result' && line.error) || (line.kind === 'tool' && line.result?.error === true)

/** What a line can be filtered by: a failed call of a subagent is a failure, a subagent's line and its tool. */
function kindsOf(line: PairedLine): string[] {
  if (line.kind === 'meta') {
    return []
  }
  return [
    ...(line.kind === 'text' && !line.nested ? [TEXT] : []),
    ...(isFailed(line) ? [FAILED] : []),
    ...(line.nested ? [SUBAGENTS] : []),
    ...(line.kind === 'tool' ? [line.tool] : []),
  ]
}

const LEADING = [TEXT, FAILED, SUBAGENTS]

/** The kinds the log holds with their number of lines: text, failures and subagents, then the tools, most used first. */
export function logKinds(lines: PairedLine[]): { kind: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const kind of lines.flatMap(kindsOf)) {
    counts.set(kind, (counts.get(kind) ?? 0) + 1)
  }
  const tools = [...counts].filter(([kind]) => !LEADING.includes(kind)).sort(([, a], [, b]) => b - a)
  const leading = LEADING.flatMap((kind): [string, number][] => {
    const count = counts.get(kind)
    return count === undefined ? [] : [[kind, count]]
  })
  return [...leading, ...tools].map(([kind, count]) => ({ kind, count }))
}

export const isFiltering = ({ query, kinds }: LogFilter) => query.trim() !== '' || kinds.length > 0

/** The text as the page shows it: the log writes a tool's line breaks ` ⏎ `. */
export const shownText = (text: string) => text.replaceAll(' ⏎ ', '\n')

export const holds = (text: string, query: string) =>
  query.trim() !== '' && shownText(text).toLowerCase().includes(query.trim().toLowerCase())

function textsOf(line: PairedLine): string[] {
  return line.kind === 'tool' ? [line.tool, line.input, line.result?.text ?? ''] : [line.text]
}

export function isShown(line: PairedLine, { query, kinds }: LogFilter): boolean {
  const ofKind = kinds.length === 0 || kindsOf(line).some((kind) => kinds.includes(kind))
  return ofKind && (query.trim() === '' || textsOf(line).some((text) => holds(text, query)))
}
