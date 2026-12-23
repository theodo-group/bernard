import { AttemptId } from '@bernard/contracts/ids'
import { describe, expect, it } from 'vitest'
import { api, IDENTITY, setUpViewer, telemetry } from '#viewer/test/helpers.ts'

setUpViewer()

describe('the viewer API', () => {
  it('reads the subagents a session launched from its raw output', async () => {
    const run = telemetry.start(IDENTITY)
    const output = { kind: 'attempt-output', attempt: AttemptId.parse('invoices-01/03-code-review-1') } as const
    const lines = [
      {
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
      },
      {
        type: 'assistant',
        parent_tool_use_id: 'a',
        message: { content: [{ type: 'tool_use', name: 'Write', input: { file_path: 'tmp/review.json' } }] },
      },
      {
        type: 'user',
        message: { content: [{ type: 'tool_result', tool_use_id: 'a' }] },
        tool_use_result: { status: 'completed', totalTokens: 1200, totalDurationMs: 3000, totalToolUseCount: 4 },
      },
      {
        type: 'assistant',
        message: {
          content: [
            {
              type: 'tool_use',
              id: 'b',
              name: 'Task',
              input: { subagent_type: 'review-quality', description: 'Names' },
            },
          ],
        },
      },
      { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'b', is_error: true }] } },
      'not json',
    ]
    for (const line of lines) {
      run.append(output, typeof line === 'string' ? line : JSON.stringify(line))
    }

    const subagents = await (
      await fetch(`${await api()}/api/runs/${run.run}/attempts/invoices-01/03-code-review-1/subagents`)
    ).json()

    expect(subagents).toEqual([
      {
        agent: 'review-tests',
        task: 'Tests',
        status: 'completed',
        writes: ['tmp/review.json'],
        tokens: 1200,
        durationMs: 3000,
        toolUses: 4,
      },
      { agent: 'review-quality', task: 'Names', status: 'failed', writes: [] },
    ])
  })
})

describe('the subagents of a session', () => {
  const output = { kind: 'attempt-output', attempt: AttemptId.parse('invoices-01/03-code-review-1') } as const
  const launched = (id: string) => ({
    type: 'assistant',
    message: { content: [{ type: 'tool_use', id, name: 'Agent', input: { subagent_type: id, description: id } }] },
  })
  const agents = async (url: string): Promise<unknown> => (await fetch(url)).json()
  const named = (...names: string[]) => names.map((agent) => expect.objectContaining({ agent }))

  it('are read again while the session runs, and once more only after it ended', async () => {
    const run = telemetry.start(IDENTITY)
    run.append(output, JSON.stringify(launched('review-tests')))
    const url = `${await api()}/api/runs/${run.run}/attempts/invoices-01/03-code-review-1/subagents`

    expect(await agents(url)).toEqual(named('review-tests'))
    run.append(output, JSON.stringify(launched('review-quality')))
    expect(await agents(url)).toEqual(named('review-tests', 'review-quality'))
    run.append(output, JSON.stringify(launched('review-security-bugs')))
    expect(await agents(`${url}?ended`)).toEqual(named('review-tests', 'review-quality', 'review-security-bugs'))
    run.append(output, JSON.stringify(launched('review-naming')))
    expect(await agents(`${url}?ended`)).toEqual(named('review-tests', 'review-quality', 'review-security-bugs'))
  })
})
