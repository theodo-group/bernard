import { describe, expect, it } from 'vitest'
import { readSubagents } from './subagents.ts'

const line = (value: unknown) => JSON.stringify(value)

describe('reading the subagents of a session', () => {
  it('reports a launched subagent as running while no result has come back', () => {
    const lines = [
      line({
        type: 'assistant',
        message: {
          content: [
            {
              type: 'tool_use',
              id: 'a',
              name: 'Agent',
              input: { subagent_type: 'review-tests', description: 'Tests' },
            },
          ],
        },
      }),
    ]
    expect(readSubagents(lines)).toEqual([{ agent: 'review-tests', task: 'Tests', status: 'running', writes: [] }])
  })

  it('marks a subagent completed once its result comes back', () => {
    const lines = [
      line({
        type: 'assistant',
        message: {
          content: [
            {
              type: 'tool_use',
              id: 'a',
              name: 'Agent',
              input: { subagent_type: 'review-tests', description: 'Tests' },
            },
          ],
        },
      }),
      line({
        type: 'user',
        message: { content: [{ type: 'tool_result', tool_use_id: 'a' }] },
        tool_use_result: { status: 'completed', totalTokens: 1200, totalDurationMs: 3400, totalToolUseCount: 5 },
      }),
    ]
    expect(readSubagents(lines)).toEqual([
      {
        agent: 'review-tests',
        task: 'Tests',
        status: 'completed',
        writes: [],
        tokens: 1200,
        durationMs: 3400,
        toolUses: 5,
      },
    ])
  })

  it('skips lines that are not JSON', () => {
    expect(readSubagents(['not json'])).toEqual([])
  })
})
