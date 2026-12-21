import type { HarnessUsage } from '@bernard/orchestrator/step/step'
import { z } from 'zod'

/** One line of a Copilot `--output-format json` session. */
const SessionEventSchema = z.object({
  type: z.string(),
  exitCode: z.number().optional(),
  sessionId: z.string().optional(),
  usage: z.object({ sessionDurationMs: z.number().optional() }).optional(),
  data: z
    .object({
      content: z.string().optional(),
      /** Set on the events of a subagent: the `task` call that started it. */
      parentToolCallId: z.string().optional(),
      toolCallId: z.string().optional(),
      toolName: z.string().optional(),
      arguments: z.record(z.string(), z.unknown()).optional(),
      success: z.boolean().optional(),
      error: z.union([z.object({ message: z.string().optional() }), z.string()]).optional(),
      result: z.object({ content: z.string().optional() }).optional(),
      agentName: z.string().optional(),
      model: z.string().optional(),
      chosenModel: z.string().optional(),
      newModel: z.string().nullish(),
      /** On `session.usage_checkpoint`: the session's AI credits so far, in billionths of a credit. */
      totalNanoAiu: z.number().optional(),
    })
    .optional(),
})
export type SessionEvent = z.output<typeof SessionEventSchema>
type SessionData = NonNullable<SessionEvent['data']>

export function parseEvent(line: string): SessionEvent | undefined {
  let value: unknown
  try {
    value = JSON.parse(line)
  } catch {
    return undefined
  }
  const parsed = SessionEventSchema.safeParse(value)
  return parsed.success ? parsed.data : undefined
}

/**
 * One line of a Copilot session, turned into a line a human can follow, and the model the session runs on once it
 * reports one. Copilot reports AI credits, not dollars.
 */
export function describeLine(line: string): { text?: string; usage?: HarnessUsage; model?: string } {
  const event = parseEvent(line)
  if (event === undefined) {
    return line.trim() ? { text: line } : {}
  }
  const data = event.data ?? {}
  const indent = data.parentToolCallId ? '    │ ' : ''
  if (event.type === 'result') {
    const minutes =
      typeof event.usage?.sessionDurationMs === 'number' ? (event.usage.sessionDurationMs / 60000).toFixed(1) : '?'
    return { text: `■ exit ${event.exitCode ?? '?'} in ${minutes} min` }
  }
  if (event.type === 'session.usage_checkpoint' && data.totalNanoAiu !== undefined) {
    const aiCredits = data.totalNanoAiu / 1e9
    return { text: `■ ${aiCredits.toFixed(2)} AI credits`, usage: { aiCredits } }
  }
  const model = data.parentToolCallId ? undefined : reportedModel(event.type, data)
  if (model !== undefined) {
    return { model }
  }
  const text = describeData(event.type, { data, indent })
  return text === undefined ? {} : { text }
}

function reportedModel(type: string, data: SessionData): string | undefined {
  if (type === 'session.auto_mode_resolved') {
    return data.chosenModel
  }
  if (type === 'session.model_change' && data.newModel !== 'auto') {
    return data.newModel ?? undefined
  }
  return undefined
}

function describeData(type: string, { data, indent }: { data: SessionData; indent: string }): string | undefined {
  if (type === 'assistant.message' && data.content?.trim()) {
    return `${indent}${data.content.trim()}`
  }
  if (type === 'tool.execution_start') {
    return `${indent}→ ${data.toolName}${ref(data.toolCallId)} ${summarize(data.toolName, data.arguments)}`
  }
  if (type === 'tool.execution_complete' && data.success === false) {
    const error = typeof data.error === 'string' ? data.error : (data.error?.message ?? data.result?.content ?? '')
    return `${indent}✗${ref(data.toolCallId)} ${oneLine(error)}`
  }
  if (type === 'tool.execution_complete') {
    return `${indent}←${ref(data.toolCallId)} ${oneLine(data.result?.content ?? '')}`
  }
  if (type === 'subagent.started') {
    return `${indent}↳ ${data.agentName} started (${data.model})`
  }
  return undefined
}

function summarize(tool: string | undefined, input: Record<string, unknown> = {}): string {
  const pick = (key: string) => {
    const value = input[key]
    return typeof value === 'string' ? value : ''
  }
  const value =
    tool === 'bash'
      ? pick('command')
      : tool === 'task'
        ? `${pick('agent_type')}: ${pick('description')}`
        : pick('path') || pick('pattern') || JSON.stringify(input)
  return value.replaceAll('\n', ' ⏎ ').slice(0, 200)
}

function ref(id: string | undefined): string {
  return id ? `#${id.slice(-6)}` : ''
}

const RESULT_MAX = 4000

function oneLine(output: string): string {
  const trimmed = output.trim()
  const kept = trimmed.length > RESULT_MAX ? `${trimmed.slice(0, RESULT_MAX)} … (truncated)` : trimmed
  return kept.replaceAll('\n', ' ⏎ ')
}
