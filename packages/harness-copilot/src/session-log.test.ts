import { describe, expect, it } from 'vitest'
import { describeLine } from './session-log.ts'

const message = (content: string, parentToolCallId?: string) =>
  JSON.stringify({ type: 'assistant.message', data: { content, toolRequests: [], parentToolCallId } })

describe('a Copilot session line', () => {
  it('shows the messages, the tools and the end of the session', () => {
    expect(describeLine(message('Checking.'))).toEqual({ text: 'Checking.' })
    expect(
      describeLine(
        JSON.stringify({
          type: 'tool.execution_start',
          data: { toolName: 'bash', arguments: { command: 'pnpm check' } },
        }),
      ).text,
    ).toContain('pnpm check')
    expect(describeLine(JSON.stringify({ type: 'session.skills_loaded', data: {} }))).toEqual({})
  })

  describe('tool calls', () => {
    const tool = (type: string, { data, id = 'call_0123456789' }: { data: object; id?: string | undefined }) =>
      JSON.stringify({ type, data: { ...(id && { toolCallId: id }), ...data } })
    const start = (data: object, id?: string) => tool('tool.execution_start', { data, id })
    const complete = (data: object, id?: string) => tool('tool.execution_complete', { data, id })

    it('pairs each tool call with its result by the last 6 characters of its id, line breaks kept on one line', () => {
      expect(describeLine(start({ toolName: 'bash', arguments: { command: 'ls' } })).text).toBe('→ bash#456789 ls')
      expect(describeLine(complete({ success: true, result: { content: 'a\nb' } })).text).toBe('←#456789 a ⏎ b')
    })

    it('marks a failed call with ✗, falling back to its content when it gives no error message', () => {
      expect(describeLine(complete({ success: false, error: { message: 'denied' } })).text).toBe('✗#456789 denied')
      expect(describeLine(complete({ success: false, result: { content: 'exit 1' } })).text).toBe('✗#456789 exit 1')
    })

    it('keeps the prefix of a subagent’s call and output', () => {
      expect(describeLine(start({ toolName: 'bash', arguments: { command: 'ls' }, parentToolCallId: 'p' })).text).toBe(
        '    │ → bash#456789 ls',
      )
      expect(describeLine(complete({ success: true, result: { content: 'ok' }, parentToolCallId: 'p' })).text).toBe(
        '    │ ←#456789 ok',
      )
    })

    it('gives parallel calls distinct ids', () => {
      const lines = [
        start({ toolName: 'bash', arguments: { command: 'ls' } }, 'call_111111'),
        start({ toolName: 'bash', arguments: { command: 'pwd' } }, 'call_222222'),
        complete({ success: true, result: { content: 'second' } }, 'call_222222'),
        complete({ success: true, result: { content: 'first' } }, 'call_111111'),
      ].map((line) => describeLine(line).text)
      expect(lines).toEqual(['→ bash#111111 ls', '→ bash#222222 pwd', '←#222222 second', '←#111111 first'])
    })

    it('cuts an output at 4000 characters and marks it truncated', () => {
      expect(describeLine(complete({ success: true, result: { content: 'x'.repeat(5000) } })).text).toBe(
        `←#456789 ${'x'.repeat(4000)} … (truncated)`,
      )
    })

    it('gives idless lines to a call with no id', () => {
      expect(describeLine(start({ toolName: 'bash', arguments: { command: 'ls' } }, '')).text).toBe('→ bash ls')
      expect(describeLine(complete({ success: true, result: { content: 'ok' } }, '')).text).toBe('← ok')
      expect(describeLine(complete({ success: false, error: 'no' }, '')).text).toBe('✗ no')
    })

    it('shows the input and the output of a tool that is not bash', () => {
      expect(describeLine(start({ toolName: 'view', arguments: { path: 'src/a.ts' } })).text).toBe(
        '→ view#456789 src/a.ts',
      )
      expect(describeLine(complete({ success: true, result: { content: 'export {}' } })).text).toBe(
        '←#456789 export {}',
      )
    })
  })

  it('reads the AI credits of a usage checkpoint, in credits rather than billionths', () => {
    const checkpoint = describeLine(
      JSON.stringify({ type: 'session.usage_checkpoint', data: { totalNanoAiu: 1_180_962_000 } }),
    )
    expect(checkpoint.usage).toEqual({ aiCredits: 1.180962 })
    expect(checkpoint.text).toBe('■ 1.18 AI credits')
  })

  it('reads no usage of the result line, nor of a line that is not JSON', () => {
    expect(
      describeLine(JSON.stringify({ type: 'result', exitCode: 0, usage: { premiumRequests: 3 } })).usage,
    ).toBeUndefined()
    expect(describeLine('not json').usage).toBeUndefined()
  })
})

describe('the model a Copilot session reports', () => {
  const modelChange = (newModel: string, parentToolCallId?: string) =>
    JSON.stringify({
      type: 'session.model_change',
      data: {
        previousModel: null,
        newModel,
        previousReasoningEffort: null,
        reasoningEffort: null,
        source: 'startup',
        parentToolCallId,
      },
    })
  const autoResolved = (chosenModel: string, parentToolCallId?: string) =>
    JSON.stringify({
      type: 'session.auto_mode_resolved',
      data: {
        chosenModel,
        candidateModels: [chosenModel],
        routingMethod: 'auto_v2',
        fallback: false,
        parentToolCallId,
      },
    })

  it('reads no model of a switch to auto', () => {
    expect(describeLine(modelChange('auto'))).toEqual({})
  })

  it('reads the model auto resolved to, with no text', () => {
    expect(describeLine(autoResolved('gpt-5.6-luna'))).toEqual({ model: 'gpt-5.6-luna' })
  })

  it('reads the named model a session switches to, with no text', () => {
    expect(describeLine(modelChange('claude-sonnet-4.5'))).toEqual({ model: 'claude-sonnet-4.5' })
  })

  it('reads no model of a subagent’s events', () => {
    expect(describeLine(modelChange('claude-sonnet-4.5', 'call_1'))).toEqual({})
    expect(describeLine(autoResolved('gpt-5.6-luna', 'call_1'))).toEqual({})
  })
})
