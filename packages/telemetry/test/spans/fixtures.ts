import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import type { RunIdentity } from '@bernard/contracts/record/run-identity'
import { InMemorySpanExporter, type ReadableSpan, SimpleSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace'
import { expect } from 'vitest'
import { exportOpenSpans } from '#telemetry/span-export.ts'
import { spanBuilder } from '#telemetry/spans/spans.ts'

export const fixture = (name: string) =>
  readFileSync(join(import.meta.dirname, '..', 'fixtures', `${name}.jsonl`), 'utf8')
    .split('\n')
    .filter(Boolean)

export const IDENTITY: RunIdentity = {
  feature: FeatureName.parse('7'),
  command: 'run',
  pid: 1,
  startedAt: '2026-11-01T10:00:00.000Z',
}

export function setup(run = 'run-1', identity = IDENTITY) {
  const exporter = new InMemorySpanExporter()
  const provider = new TracerProvider({
    spanProcessors: [exportOpenSpans(exporter, new SimpleSpanProcessor({ exporter }))],
  })
  const builder = spanBuilder(provider.getTracer('test'), { run, identity })
  return {
    builder,
    ended: () => exporter.getFinishedSpans().filter((span) => span.ended),
    open: () => exporter.getFinishedSpans().filter((span) => !span.ended),
  }
}

export function build(lines: string[], identity = IDENTITY) {
  const spans = setup('run-1', identity)
  for (const line of lines) {
    spans.builder.feed(line)
  }
  return spans
}

export const ms = ([seconds, nanos]: [number, number]) => seconds * 1000 + nanos / 1e6
export const at = (time: string) => Date.parse(`2026-11-01T${time}.000Z`)
export const idOf = (span: ReadableSpan) => span.spanContext().spanId

export function named(spans: ReadableSpan[], { name, parent }: { name: string; parent?: ReadableSpan }) {
  const found = spans.filter(
    (span) => span.name === name && (parent === undefined || span.parentSpanContext?.spanId === idOf(parent)),
  )
  expect(found, name).toHaveLength(1)
  const [span] = found
  if (span === undefined) {
    throw new Error(`no span ${name}`)
  }
  return span
}

export const parentOf = (spans: ReadableSpan[], span: ReadableSpan) =>
  spans.find((candidate) => idOf(candidate) === span.parentSpanContext?.spanId)
