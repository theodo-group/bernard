import { splitStamp } from '#telemetry/log-stamp.ts'

type ToolLine = {
  at?: string | undefined
  kind: 'tool'
  nested: boolean
  ref?: string | undefined
  tool: string
  input: string
}
export type ResultLine = {
  at?: string | undefined
  kind: 'result'
  nested: boolean
  ref?: string | undefined
  error: boolean
  text: string
}
export type LogLine =
  | { at?: string | undefined; kind: 'meta'; text: string }
  | ToolLine
  | ResultLine
  | { at?: string | undefined; kind: 'text'; nested: boolean; text: string }

export type PairedToolLine = ToolLine & { result?: ResultLine | undefined }
export type PairedLine = Exclude<LogLine, ToolLine> | PairedToolLine

const NESTED = /^\s*│ ?/

export function parseLogLine(stamped: string): LogLine {
  const { at, line } = splitStamp(stamped)
  return { ...parseUnstamped(line), at }
}

function parseUnstamped(line: string): LogLine {
  if (line.startsWith('▶') || line.startsWith('■')) {
    return { kind: 'meta', text: line }
  }
  const nested = NESTED.test(line)
  const rest = line.replace(NESTED, '')
  const call = /^→ ([^\s#]+)(?:#(\S+))? ?(.*)$/.exec(rest)
  if (call) {
    return { kind: 'tool', nested, ref: call[2], tool: call[1] ?? '', input: call[3] ?? '' }
  }
  const result = /^([←✗])(?:#(\S+))? (.*)$/.exec(rest)
  if (result) {
    return { kind: 'result', nested, ref: result[2], error: result[1] === '✗', text: result[3] ?? '' }
  }
  return { kind: 'text', nested, text: rest }
}

// WARNING: a result paired with its call becomes null, not removed: the log's index is its React key.
export function pairResults(lines: LogLine[]): (PairedLine | null)[] {
  const results = new Map<string, ResultLine>()
  const calls = new Set<string>()
  for (const line of lines) {
    if (line.kind === 'result' && line.ref !== undefined) {
      results.set(line.ref, line)
    }
    if (line.kind === 'tool' && line.ref !== undefined) {
      calls.add(line.ref)
    }
  }
  return lines.map((line) => {
    if (line.kind === 'result' && line.ref !== undefined && calls.has(line.ref)) {
      return null
    }
    if (line.kind === 'tool' && line.ref !== undefined) {
      return { ...line, result: results.get(line.ref) }
    }
    return line
  })
}
