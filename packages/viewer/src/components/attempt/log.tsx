import type { PairedLine, PairedToolLine, ResultLine } from '@bernard/telemetry/log-line'
import { type ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useFormat } from '#viewer/src/format.ts'
import { holds, isShown, type LogFilter, shownText } from '#viewer/src/run/log-filter.ts'

// A session's readable log, as the drivers write it (harness-claude-code/src/session-log.ts, harness-copilot/src/session-log.ts),
// each line stored by the telemetry as `<ISO time> <line>` (telemetry/src/log-stamp.ts): `▶ session …` and `■ success in …` around the session, `→ <Tool>#<id> <input>` for a tool call, `←#<id> <output>`
// for its result and `✗#<id> <error>` for a failed one, the agent's text otherwise. The id is the last 6 characters
// of the harness's call id, and pairs a result with its call; a call with no id has none (`→ <Tool> <input>`,
// `← <output>`, `✗ <error>`). A subagent's lines start with `│ `. A tool's input and output are on one line, their
// line breaks written ` ⏎ `, an output cut at 4000 characters and ending in `… (truncated)`.

/** A subagent's lines, indented under the call that launched it. */
const NESTED_CLASS = 'ms-3 border-separator border-l-2 ps-2'

const PREVIEW_LINES = 12
const PREVIEW_CHARACTERS = 1500

/** The text, each place the search finds marked. */
function Found({ text, query }: { text: string; query: string }) {
  const searched = query.trim().toLowerCase()
  if (searched === '') {
    return text
  }
  const parts: ReactNode[] = []
  const lower = text.toLowerCase()
  let from = 0
  for (let at = lower.indexOf(searched); at !== -1; at = lower.indexOf(searched, from)) {
    parts.push(text.slice(from, at), <mark key={at}>{text.slice(at, at + searched.length)}</mark>)
    from = at + searched.length
  }
  return [...parts, text.slice(from)]
}

function ToolResult({ result, query }: { result: ResultLine; query: string }) {
  const { t } = useTranslation()
  const [full, setFull] = useState(false)
  const output = shownText(result.text)
  const lines = output.split('\n')
  const preview = lines.slice(0, PREVIEW_LINES).join('\n').slice(0, PREVIEW_CHARACTERS)
  const long = preview.length < output.length
  const whole = full || !long || (holds(output, query) && !holds(preview, query))
  return (
    <div
      className={`mt-0.5 mb-1.5 whitespace-pre-wrap break-all rounded-md bg-surface p-2 ${result.error ? 'border border-danger text-danger' : 'text-muted'}`}
    >
      <Found query={query} text={whole ? output || t('attempt.log.noOutput') : `${preview}…`} />
      {long && (full || !whole) && (
        <button className="mt-1 block text-accent hover:underline" onClick={() => setFull(!full)} type="button">
          {whole
            ? t('attempt.log.showLess')
            : t('attempt.log.showAll', {
                lines: t('attempt.log.lines', { count: lines.length }),
                characters: t('attempt.log.characters', { count: output.length }),
              })}
        </button>
      )}
    </div>
  )
}

function ToolCall({ call, query }: { call: PairedToolLine; query: string }) {
  const failed = call.result?.error === true
  return (
    <div className={call.nested ? NESTED_CLASS : ''}>
      {/* A tool call on one line, red when it failed; open, its whole input, then its output. */}
      <details className="group" open={failed || holds(call.result?.text ?? '', query)}>
        <summary
          className={`flex cursor-pointer list-none items-baseline gap-2 py-px [&::-webkit-details-marker]:hidden ${failed ? 'text-danger' : ''}`}
        >
          <span
            className={`shrink-0 rounded-md px-1.5 font-semibold ${call.nested ? 'bg-default text-muted' : 'bg-accent-soft text-accent-soft-foreground'}`}
          >
            {call.tool}
          </span>
          <span className={`min-w-0 truncate group-open:hidden ${call.nested && !failed ? 'text-muted' : ''}`}>
            <Found query={query} text={call.input} />
          </span>
        </summary>
        <div className="mt-0.5 mb-1.5 whitespace-pre-wrap break-all rounded-md bg-surface p-2">
          <Found query={query} text={shownText(call.input)} />
        </div>
        {call.result ? <ToolResult query={query} result={call.result} /> : <div className="mb-1.5 text-muted">…</div>}
      </details>
    </div>
  )
}

function Line({ line, query }: { line: PairedLine; query: string }) {
  const { clock } = useFormat()
  return (
    <div className="flex items-baseline gap-2">
      <time className="w-[8ch] shrink-0 text-muted tabular-nums" dateTime={line.at}>
        {clock(line.at)}
      </time>
      <div className="min-w-0 flex-1">
        <LineBody line={line} query={query} />
      </div>
    </div>
  )
}

function LineBody({ line, query }: { line: PairedLine; query: string }) {
  if (line.kind === 'meta') {
    return <div className="my-1.5 font-semibold text-success">{line.text}</div>
  }
  const nested = line.nested ? NESTED_CLASS : ''
  if (line.kind === 'tool') {
    return <ToolCall call={line} query={query} />
  }
  if (line.kind === 'result') {
    return (
      <div className={nested}>
        <ToolResult query={query} result={line} />
      </div>
    )
  }
  return (
    <p className={`${nested} my-0.5 whitespace-pre-wrap font-sans text-sm ${line.nested ? 'text-muted' : ''}`}>
      <Found query={query} text={line.text} />
    </p>
  )
}

export function AttemptLog({ lines, filter }: { lines: (PairedLine | null)[]; filter: LogFilter }) {
  // A log only grows: its lines never move, so their index is their identity.
  return lines.map((line, index) =>
    line === null || !isShown(line, filter) ? null : <Line key={index} line={line} query={filter.query} />,
  )
}
