import { describe, expect, it } from 'vitest'
import { describeLine } from './session-log.ts'

describe('a Claude Code session line', () => {
  const call = (
    id: string | undefined,
    { name = 'Bash', input = { command: 'ls' }, parent }: { name?: string; input?: object; parent?: string } = {},
  ) =>
    JSON.stringify({
      type: 'assistant',
      ...(parent && { parent_tool_use_id: parent }),
      message: { content: [{ type: 'tool_use', ...(id && { id }), name, input }] },
    })
  const answer = (id: string | undefined, { parent, ...fields }: { parent?: string } & Record<string, unknown>) =>
    JSON.stringify({
      type: 'user',
      ...(parent && { parent_tool_use_id: parent }),
      message: { content: [{ type: 'tool_result', ...(id && { tool_use_id: id }), ...fields }] },
    })

  it('pairs each tool call with its result by the last 6 characters of its id, line breaks kept on one line', () => {
    expect(describeLine(call('toolu_01Gz5bZxWczhnkiXJ5vzD7DN')).text).toBe('→ Bash#vzD7DN ls')
    expect(describeLine(answer('toolu_01Gz5bZxWczhnkiXJ5vzD7DN', { content: 'a\nb', is_error: false })).text).toBe(
      '←#vzD7DN a ⏎ b',
    )
  })

  it('marks a failed call with ✗', () => {
    expect(
      describeLine(
        answer('toolu_01Gz5bZxWczhnkiXJ5vzD7DN', {
          content: [{ type: 'text', text: 'no such file' }],
          is_error: true,
        }),
      ).text,
    ).toBe('✗#vzD7DN no such file')
  })

  it('keeps the prefix of a subagent’s call and output', () => {
    expect(
      describeLine(call('toolu_AAAAAA', { name: 'Bash', input: { command: 'ls' }, parent: 'toolu_parent' })).text,
    ).toBe('    │ → Bash#AAAAAA ls')
    expect(describeLine(answer('toolu_AAAAAA', { content: 'ok', parent: 'toolu_parent' })).text).toBe(
      '    │ ←#AAAAAA ok',
    )
  })

  it('gives parallel calls distinct ids', () => {
    const lines = [
      call('toolu_111111'),
      call('toolu_222222'),
      answer('toolu_222222', { content: 'second' }),
      answer('toolu_111111', { content: 'first' }),
    ].map((line) => describeLine(line).text)
    expect(lines).toEqual(['→ Bash#111111 ls', '→ Bash#222222 ls', '←#222222 second', '←#111111 first'])
  })

  it('cuts an output at 4000 characters and marks it truncated', () => {
    const text = describeLine(answer('toolu_111111', { content: 'x'.repeat(5000) })).text
    expect(text).toBe(`←#111111 ${'x'.repeat(4000)} … (truncated)`)
  })

  it('gives idless lines to a call with no id', () => {
    expect(describeLine(call(undefined)).text).toBe('→ Bash ls')
    expect(describeLine(answer(undefined, { content: 'ok' })).text).toBe('← ok')
    expect(describeLine(answer(undefined, { content: 'no', is_error: true })).text).toBe('✗ no')
  })

  it('shows the input and the output of a tool that is not Bash', () => {
    expect(describeLine(call('toolu_111111', { name: 'Read', input: { file_path: 'src/a.ts' } })).text).toBe(
      '→ Read#111111 src/a.ts',
    )
    expect(describeLine(call('toolu_222222', { name: 'Grep', input: { pattern: 'TODO' } })).text).toBe(
      '→ Grep#222222 TODO',
    )
    expect(describeLine(answer('toolu_222222', { content: 'a.ts:1: TODO' })).text).toBe('←#222222 a.ts:1: TODO')
  })
})

describe('a denied action', () => {
  const denial = (fields: object) =>
    JSON.stringify({
      type: 'system',
      subtype: 'permission_denied',
      tool_name: 'Bash',
      tool_use_id: 'toolu_01Gz5bZxWczhnkiXJ5vzD7DN',
      message: 'Permission for this action was denied.\nReason: [Exfiltration]',
      session_id: 's1',
      ...fields,
    })

  it('shows the tool, its call and the reason of the denial', () => {
    expect(describeLine(denial({})).text).toBe(
      '⊘ Bash#vzD7DN denied: Permission for this action was denied. ⏎ Reason: [Exfiltration]',
    )
  })

  it('keeps the prefix of a subagent’s denial', () => {
    expect(describeLine(denial({ agent_id: 'a1', message: 'no' })).text).toBe('    │ ⊘ Bash#vzD7DN denied: no')
  })
})

describe('the usage of a result line', () => {
  const result = (fields: object) => JSON.stringify({ type: 'result', subtype: 'success', num_turns: 3, ...fields })

  it('sums the cache into the input tokens and reads the cost of the result line', () => {
    const line = result({
      total_cost_usd: 0.42,
      usage: { input_tokens: 10, cache_creation_input_tokens: 200, cache_read_input_tokens: 3000, output_tokens: 70 },
    })
    expect(describeLine(line).usage).toEqual({ inputTokens: 3210, outputTokens: 70, costUsd: 0.42 })
  })

  it('leaves absent what the line does not give, never 0', () => {
    expect(describeLine(result({ usage: { output_tokens: 5, input_tokens: 'many' } })).usage).toEqual({
      outputTokens: 5,
    })
    expect(describeLine(result({})).usage).toBeUndefined()
  })

  it('gives no usage on a line that is not a result, or not JSON', () => {
    expect(describeLine(JSON.stringify({ type: 'system', subtype: 'init' })).usage).toBeUndefined()
    expect(describeLine('not json').usage).toBeUndefined()
  })
})

describe('the model of an init line', () => {
  const init = (fields: object) =>
    JSON.stringify({ type: 'system', subtype: 'init', session_id: 'abc', model: 'claude-opus-4-7', ...fields })

  it('reads the model the session reports on its init line, and keeps its text', () => {
    expect(describeLine(init({}))).toEqual({ text: '▶ session abc (claude-opus-4-7)', model: 'claude-opus-4-7' })
  })

  it('reads no model of a subagent’s init line', () => {
    expect(describeLine(init({ parent_tool_use_id: 'toolu_01' }))).toEqual({
      text: '▶ session abc (claude-opus-4-7)',
    })
  })
})
