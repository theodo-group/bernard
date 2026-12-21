import { describe, expect, it } from 'vitest'
import { pairResults, parseLogLine } from './log-line.ts'

const pair = (...lines: string[]) => pairResults(lines.map(parseLogLine))

describe('reading a line of a session log', () => {
  it('reads a call, a result and an error, with and without the subagent prefix', () => {
    expect(parseLogLine('→ Bash#abc123 ls ⏎ pwd')).toEqual({
      kind: 'tool',
      nested: false,
      ref: 'abc123',
      tool: 'Bash',
      input: 'ls ⏎ pwd',
    })
    expect(parseLogLine('    │ ←#abc123 ok')).toEqual({
      kind: 'result',
      nested: true,
      ref: 'abc123',
      error: false,
      text: 'ok',
    })
    expect(parseLogLine('✗#abc123 denied')).toEqual({
      kind: 'result',
      nested: false,
      ref: 'abc123',
      error: true,
      text: 'denied',
    })
    expect(parseLogLine('│ → Read#abc123 a.ts')).toMatchObject({ kind: 'tool', nested: true, tool: 'Read' })
  })

  it('reads the idless forms', () => {
    expect(parseLogLine('→ Bash ls')).toEqual({
      kind: 'tool',
      nested: false,
      ref: undefined,
      tool: 'Bash',
      input: 'ls',
    })
    expect(parseLogLine('← ok')).toMatchObject({ kind: 'result', ref: undefined, error: false, text: 'ok' })
    expect(parseLogLine('✗ no')).toMatchObject({ kind: 'result', ref: undefined, error: true, text: 'no' })
  })

  it('does not read the old form of a call', () => {
    expect(parseLogLine('→ #J5vzD7DN Bash ls')).toMatchObject({ kind: 'text' })
  })
})

describe('pairing each tool output with its call', () => {
  it('attaches each output to its call, whatever the order they arrive in', () => {
    const [first, second, a, b] = pair('→ Read#111111 a.ts', '→ Grep#222222 TODO', '←#222222 hit', '←#111111 content')
    expect(first).toMatchObject({ tool: 'Read', result: { text: 'content' } })
    expect(second).toMatchObject({ tool: 'Grep', result: { text: 'hit' } })
    expect([a, b]).toEqual([null, null])
  })

  it('leaves a call with no output yet without one', () => {
    expect(pair('→ Agent#111111 x')[0]).toMatchObject({ tool: 'Agent', result: undefined })
  })

  it('keeps a failed result failed', () => {
    expect(pair('→ Bash#111111 ls', '✗#111111 denied')[0]).toMatchObject({ result: { error: true } })
  })

  it('keeps an output whose call is not in the log on its own line', () => {
    expect(pair('←#111111 lost')).toMatchObject([{ kind: 'result', text: 'lost' }])
  })

  it('pairs no output with a call that has no id', () => {
    expect(pair('→ Bash ls', '← ok')).toMatchObject([
      { kind: 'tool', tool: 'Bash' },
      { kind: 'result', text: 'ok' },
    ])
    expect(pair('→ Bash ls', '← ok')[0]).not.toHaveProperty('result.text')
  })

  it('leaves the other lines as they are', () => {
    expect(pair('▶ session x', 'Hello')).toMatchObject([{ kind: 'meta' }, { kind: 'text', text: 'Hello' }])
  })
})

describe('the time of a session log line', () => {
  const At = '2026-11-27T10:00:00.000Z'

  it('reads the stamp of a line, and none from an unstamped one', () => {
    expect(parseLogLine(`${At} → Bash#abc123 ls`)).toMatchObject({ at: At, kind: 'tool', tool: 'Bash', input: 'ls' })
    expect(parseLogLine(`${At} ▶ session 1`)).toEqual({ at: At, kind: 'meta', text: '▶ session 1' })
    expect(parseLogLine('→ Bash#abc123 ls').at).toBeUndefined()
  })

  it('reads the stamp of a subagent’s line', () => {
    expect(parseLogLine(`${At} │ → Read#abc123 a.ts`)).toMatchObject({
      at: At,
      kind: 'tool',
      nested: true,
      tool: 'Read',
    })
  })

  it('keeps the time of a call paired with its result', () => {
    const [call] = pair(`${At} → Bash#abc123 ls`, '2026-11-27T10:00:05.000Z ←#abc123 ok')

    expect(call).toMatchObject({ at: At, result: { at: '2026-11-27T10:00:05.000Z' } })
  })
})
