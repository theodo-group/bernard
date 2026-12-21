import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AttemptId } from '@bernard/contracts/ids'
import { aRunIdentity } from '@bernard/testing/run-identity'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { jsonlTelemetry } from './jsonl.ts'
import { withSpans } from './otlp.ts'
import type { SpanBuilder } from './spans/spans.ts'
import type { RunWriter } from './telemetry.ts'

const IDENTITY = aRunIdentity()

const TRACE = { kind: 'trace' } as const

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'bernard-otlp-'))
})

const writerOf = (): RunWriter => jsonlTelemetry(join(dir, 'runs')).start(IDENTITY)
const traceOf = (writer: RunWriter) =>
  readFileSync(join(writer.location, 'events.jsonl'), 'utf8').split('\n').filter(Boolean)

describe('a trace written through the span builder', () => {
  it('writes a trace line first, then feeds the builder', () => {
    const writer = writerOf()
    const order: string[] = []
    const feed = vi.fn((line: string) => order.push(`feed ${traceOf(writer).includes(line)}`))
    const wrapped = withSpans(writer, { builder: { feed, end: vi.fn() }, shutdown: async () => {}, say: vi.fn() })
    wrapped.append(TRACE, 'one')
    expect(order).toEqual(['feed true'])
    expect(traceOf(writer)).toEqual(['one'])
    expect(wrapped.run).toBe(writer.run)
    expect(wrapped.location).toBe(writer.location)
  })

  it('passes the other streams, the machines and the snapshots through, without feeding the builder', () => {
    const writer = writerOf()
    const feed = vi.fn()
    const wrapped = withSpans(writer, { builder: { feed, end: vi.fn() }, shutdown: async () => {}, say: vi.fn() })
    wrapped.append({ kind: 'attempt-log', attempt: AttemptId.parse('local/a') }, 'log line')
    wrapped.snapshot('feature', { status: 'active', value: 'x', context: {} })
    wrapped.machines({ feature: { mermaid: 'm', definition: {} }, tickets: {} })
    expect(feed).not.toHaveBeenCalled()
    expect(readFileSync(join(writer.location, 'attempts', 'local', 'a.log'), 'utf8')).toMatch(/^\S+Z log line\n$/)
    expect(readFileSync(join(writer.location, 'machines.json'), 'utf8')).toContain('"feature"')
  })

  it('keeps writing, and says it once, when the builder throws', () => {
    const writer = writerOf()
    const say = vi.fn()
    const builder: SpanBuilder = {
      feed: () => {
        throw new Error('no span')
      },
      end: vi.fn(),
    }
    const wrapped = withSpans(writer, { builder, shutdown: async () => {}, say })
    wrapped.append(TRACE, 'one')
    wrapped.append(TRACE, 'two')
    expect(traceOf(writer)).toEqual(['one', 'two'])
    expect(say).toHaveBeenCalledOnce()
    expect(say.mock.calls[0]?.[0]).toContain('no span')
  })

  it('does not feed the builder a line the wrapped writer could not write', () => {
    const writer = writerOf()
    const feed = vi.fn()
    const wrapped = withSpans(
      {
        ...writer,
        append: () => {
          throw new Error('disk full')
        },
      },
      { builder: { feed, end: vi.fn() }, shutdown: async () => {}, say: vi.fn() },
    )
    expect(() => wrapped.append(TRACE, 'one')).toThrow('disk full')
    expect(feed).not.toHaveBeenCalled()
  })

  it('closes the exporter, then the wrapped writer, and says a failed flush once', async () => {
    const writer = writerOf()
    const order: string[] = []
    const close = vi.spyOn(writer, 'close').mockImplementation(async () => void order.push('writer'))
    const say = vi.fn()
    const wrapped = withSpans(writer, {
      builder: { feed: vi.fn(), end: vi.fn() },
      shutdown: async () => {
        order.push('shutdown')
        throw new Error('backend down')
      },
      say,
    })
    await wrapped.close()
    await wrapped.close()
    expect(order).toEqual(['shutdown', 'writer', 'shutdown', 'writer'])
    expect(close).toHaveBeenCalledTimes(2)
    expect(say).toHaveBeenCalledOnce()
    expect(say.mock.calls[0]?.[0]).toContain('backend down')
  })
})
