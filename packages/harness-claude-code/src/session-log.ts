import type { HarnessUsage } from '@bernard/orchestrator/step/step'
import { z } from 'zod'

/**
 * One line of a Claude Code `stream-json` session, turned into a line a human can follow, its usage on the `result`
 * line, and the model the session runs on, on its own `init` line.
 */
export function describeLine(line: string): { text?: string; usage?: HarnessUsage; model?: string } {
  let value: unknown
  try {
    value = JSON.parse(line)
  } catch {
    return { text: line }
  }
  const denied = DeniedLineSchema.safeParse(value)
  if (denied.success) {
    return { text: describeDenial(denied.data) }
  }
  const parsed = StreamEventSchema.safeParse(value)
  if (!parsed.success) {
    return { text: line }
  }
  const event = parsed.data
  const indent = event.parent_tool_use_id ? '    │ ' : ''
  if (event.type === 'system' && event.subtype === 'init') {
    const text = `▶ session ${event.session_id} (${event.model})`
    return event.model !== undefined && !event.parent_tool_use_id ? { text, model: event.model } : { text }
  }
  if (event.type === 'result') {
    return describeResult(event)
  }
  if (event.type !== 'assistant' && event.type !== 'user') {
    return {}
  }
  const lines = (event.message?.content ?? []).flatMap((block) => describeBlock(block, { event, indent }))
  return lines.length > 0 ? { text: lines.join('\n') } : {}
}

function describeResult(event: StreamEvent): { text: string; usage?: HarnessUsage } {
  const usage = usageOf(event)
  const minutes = typeof event.duration_ms === 'number' ? (event.duration_ms / 60000).toFixed(1) : '?'
  return {
    text: `■ ${event.subtype} in ${minutes} min, ${event.num_turns} turns${usage.costUsd !== undefined ? `, $${usage.costUsd.toFixed(2)}` : ''}`,
    ...(Object.keys(usage).length > 0 && { usage }),
  }
}

function describeDenial({ tool_name, tool_use_id, agent_id, message }: DeniedLine): string {
  return `${agent_id ? '    │ ' : ''}⊘ ${tool_name}${ref(tool_use_id)} denied: ${oneLine(message ?? '')}`
}

function describeBlock(block: ContentBlock, { event, indent }: { event: StreamEvent; indent: string }): string[] {
  if (block.type === 'text' && event.type === 'assistant' && block.text?.trim()) {
    return [`${indent}${block.text.trim()}`]
  }
  if (block.type === 'tool_use') {
    return [`${indent}→ ${block.name}${ref(block.id)} ${summarize(block.name, block.input)}`]
  }
  if (block.type === 'tool_result') {
    return [`${indent}${block.is_error ? '✗' : '←'}${ref(block.tool_use_id)} ${oneLine(text(block.content))}`]
  }
  return []
}

/** Everything the model read counts as input: the prompt, and what the cache wrote and served. A missing field stays absent. */
function usageOf(event: StreamEvent): HarnessUsage {
  const number = (value: unknown) => (typeof value === 'number' ? value : undefined)
  const reads = [
    event.usage?.input_tokens,
    event.usage?.cache_creation_input_tokens,
    event.usage?.cache_read_input_tokens,
  ]
    .map(number)
    .filter((value) => value !== undefined)
  const inputTokens = reads.length > 0 ? reads.reduce((sum, value) => sum + value, 0) : undefined
  const outputTokens = number(event.usage?.output_tokens)
  const costUsd = number(event.total_cost_usd)
  return {
    ...(inputTokens !== undefined && { inputTokens }),
    ...(outputTokens !== undefined && { outputTokens }),
    ...(costUsd !== undefined && { costUsd }),
  }
}

// WARNING: a usage field of the wrong type is left absent, not refused: the rest of the line still reads.
const OPTIONAL_NUMBER = z.number().optional().catch(undefined)

const ContentBlockSchema = z.object({
  type: z.string(),
  id: z.string().optional(),
  tool_use_id: z.string().optional(),
  text: z.string().optional(),
  name: z.string().optional(),
  input: z.record(z.string(), z.unknown()).optional(),
  content: z.unknown().optional(),
  is_error: z.boolean().optional(),
})

type ContentBlock = z.output<typeof ContentBlockSchema>

const StreamEventSchema = z.object({
  type: z.string(),
  subtype: z.string().optional(),
  session_id: z.string().optional(),
  model: z.string().optional(),
  parent_tool_use_id: z.string().nullish(),
  total_cost_usd: OPTIONAL_NUMBER,
  usage: z
    .object({
      input_tokens: OPTIONAL_NUMBER,
      cache_creation_input_tokens: OPTIONAL_NUMBER,
      cache_read_input_tokens: OPTIONAL_NUMBER,
      output_tokens: OPTIONAL_NUMBER,
    })
    .optional(),
  duration_ms: z.number().optional(),
  num_turns: z.number().optional(),
  message: z.object({ content: z.array(ContentBlockSchema).optional() }).optional(),
})
type StreamEvent = z.output<typeof StreamEventSchema>

const DeniedLineSchema = z.object({
  type: z.literal('system'),
  subtype: z.literal('permission_denied'),
  tool_name: z.string(),
  tool_use_id: z.string().optional(),
  agent_id: z.string().optional(),
  message: z.string().optional(),
})
type DeniedLine = z.output<typeof DeniedLineSchema>

function summarize(tool: string | undefined, input: Record<string, unknown> = {}): string {
  const pick = (key: string) => {
    const value = input[key]
    return typeof value === 'string' ? value : ''
  }
  const value =
    tool === 'Bash'
      ? pick('command')
      : tool === 'Agent' || tool === 'Task'
        ? `${pick('subagent_type')}: ${pick('description')}`
        : tool === 'Skill'
          ? pick('skill')
          : pick('file_path') || pick('pattern') || pick('path') || JSON.stringify(input)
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

function text(content: unknown): string {
  if (typeof content === 'string') {
    return content
  }
  if (Array.isArray(content)) {
    return content.map((part) => (typeof part?.text === 'string' ? part.text : '')).join('\n')
  }
  return ''
}
