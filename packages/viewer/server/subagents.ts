import { z } from 'zod'
import type { Subagent } from '#viewer/shared/api.ts'

/** The parts of a Claude Code stream event this file reads. */
const StreamEventSchema = z.object({
  type: z.string().optional(),
  parent_tool_use_id: z.string().nullish(),
  message: z.object({ content: z.unknown().optional() }).optional(),
  tool_use_result: z.unknown().optional(),
})
type StreamEvent = z.output<typeof StreamEventSchema>

const ContentBlockSchema = z.object({
  type: z.string().optional(),
  id: z.string().optional(),
  name: z.string().optional(),
  input: z
    .object({
      subagent_type: z.string().optional(),
      description: z.string().optional(),
      file_path: z.string().optional(),
    })
    .optional(),
  tool_use_id: z.string().optional(),
  is_error: z.boolean().optional(),
})

const AgentResultSchema = z.object({
  status: z.string().optional(),
  totalTokens: z.number().optional(),
  totalDurationMs: z.number().optional(),
  totalToolUseCount: z.number().optional(),
})

const blocksOf = (event: StreamEvent) =>
  Array.isArray(event.message?.content)
    ? event.message.content.flatMap((block: unknown) => {
        const parsed = ContentBlockSchema.safeParse(block)
        return parsed.success ? [parsed.data] : []
      })
    : []

function parseStreamEvent(line: string): StreamEvent | undefined {
  let value: unknown
  try {
    value = JSON.parse(line)
  } catch {
    return undefined
  }
  const parsed = StreamEventSchema.safeParse(value)
  return parsed.success ? parsed.data : undefined
}

function launchCalls(calls: Map<string, Subagent>, event: StreamEvent) {
  for (const block of blocksOf(event)) {
    if (block.type === 'tool_use' && block.id && (block.name === 'Agent' || block.name === 'Task')) {
      calls.set(block.id, {
        agent: block.input?.subagent_type ?? '?',
        task: block.input?.description ?? '',
        status: 'running',
        writes: [],
      })
    }
  }
}

function recordWrites(caller: Subagent, event: StreamEvent) {
  for (const block of blocksOf(event)) {
    if (block.type === 'tool_use' && block.name === 'Write' && block.input?.file_path) {
      caller.writes.push(block.input.file_path)
    }
  }
}

function endCalls(calls: Map<string, Subagent>, event: StreamEvent) {
  for (const block of blocksOf(event)) {
    const call = block.type === 'tool_result' && block.tool_use_id ? calls.get(block.tool_use_id) : undefined
    if (!call) {
      continue
    }
    const result = AgentResultSchema.safeParse(event.tool_use_result).data ?? {}
    Object.assign(call, {
      status: block.is_error ? 'failed' : (result.status ?? 'completed'),
      tokens: result.totalTokens,
      durationMs: result.totalDurationMs,
      toolUses: result.totalToolUseCount,
    })
  }
}

function readEvent(calls: Map<string, Subagent>, event: StreamEvent) {
  const parent = event.parent_tool_use_id ?? undefined
  const caller = parent === undefined ? undefined : calls.get(parent)
  if (event.type === 'assistant' && parent === undefined) {
    launchCalls(calls, event)
  }
  if (event.type === 'assistant' && caller) {
    recordWrites(caller, event)
  }
  if (event.type === 'user' && parent === undefined) {
    endCalls(calls, event)
  }
}

/**
 * The subagents an attempt launched, read from the lines of its raw output: who, its task, how it ended, its tokens and
 * duration, and the files it wrote, such as a reviewer's report.
 */
export function readSubagents(lines: string[]): Subagent[] {
  const calls = new Map<string, Subagent>()
  for (const line of lines) {
    const event = parseStreamEvent(line)
    if (event) {
      readEvent(calls, event)
    }
  }
  return [...calls.values()]
}
