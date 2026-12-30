// The OTLP exporter against a real endpoint: it posts over HTTP, so it is an integration test, not a unit one.

import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { join } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import { aRunIdentity } from '@bernard/testing/run-identity'
import { tempFolder } from '@bernard/testing/temp-folder'
import { heard, type Subscribe } from '@bernard/testing/waits'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { jsonlTelemetry } from '#telemetry/jsonl.ts'
import { otlpTracer, withSpans } from '#telemetry/otlp.ts'
import { spanBuilder } from '#telemetry/spans/spans.ts'
import type { RunWriter } from '#telemetry/telemetry.ts'

const IDENTITY = aRunIdentity({ feature: FeatureName.parse('7') })

const lines = readFileSync(join(import.meta.dirname, 'fixtures', 'straight.jsonl'), 'utf8')
  .split('\n')
  .filter(Boolean)
const TRACE = { kind: 'trace' } as const

let dir: string
let server: Server | undefined

beforeEach(() => {
  dir = tempFolder('bernard-otlp-')
})

afterEach(() => {
  server?.closeAllConnections()
  server?.close()
  server = undefined
})

const writerOf = (): RunWriter => jsonlTelemetry(join(dir, 'runs')).start(IDENTITY)
const traceOf = (writer: RunWriter) =>
  readFileSync(join(writer.location, 'events.jsonl'), 'utf8').split('\n').filter(Boolean)

interface Received {
  method: string | undefined
  url: string | undefined
  spans: { name: string; spanId: string; endTimeUnixNano?: string }[]
}

interface Body {
  resourceSpans: { scopeSpans: { spans: Received['spans'] }[] }[]
}

async function endpoint(): Promise<{ url: string; received: Received[]; onReceived: Subscribe }> {
  const received: Received[] = []
  const events = new EventEmitter()
  server = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => {
      const body: Body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      const spans = body.resourceSpans.flatMap((resource) => resource.scopeSpans.flatMap((scope) => scope.spans))
      received.push({ method: request.method, url: request.url, spans })
      events.emit('received')
      response.setHeader('content-type', 'application/json')
      response.end('{}')
    })
  })
  await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve))
  const address = server?.address()
  if (address === null || address === undefined || typeof address === 'string') {
    throw new Error('no address')
  }
  const onReceived: Subscribe = (changed) => {
    events.on('received', changed)
    return () => events.off('received', changed)
  }
  return { url: `http://127.0.0.1:${address.port}/v1/traces`, received, onReceived }
}

describe('exporting a run to an OTLP endpoint', () => {
  it('posts the spans to the endpoint, the open ones before they end, and returns once flushed', async () => {
    const { url, received, onReceived } = await endpoint()
    const { tracer, shutdown } = await otlpTracer(url, { env: {}, version: '0.0.0', refused: () => {} })
    const writer = writerOf()
    const wrapped = withSpans(writer, {
      builder: spanBuilder(tracer, { run: writer.run, identity: IDENTITY }),
      shutdown,
      say: vi.fn(),
    })
    const firstAttempt = lines.findIndex((line) => line.includes('"ticket":"01"') && line.includes('step.start'))
    for (const line of lines.slice(0, firstAttempt + 1)) {
      wrapped.append(TRACE, line)
    }
    const names = () => received.flatMap((r) => r.spans.map((span) => span.name))
    await heard(() => ['attempt 1', 'ticket 01'].every((name) => names().includes(name)), {
      what: () => `the spans of attempt 1 and ticket 01, the endpoint having received ${names().join(', ')}`,
      subscribe: onReceived,
    })
    expect(
      received
        .flatMap((r) => r.spans)
        .filter((span) => span.name === 'ticket 01' && (span.endTimeUnixNano ?? '0') === '0'),
    ).toHaveLength(1)

    for (const line of lines.slice(firstAttempt + 1)) {
      wrapped.append(TRACE, line)
    }
    await wrapped.close()

    expect(received.every((r) => r.method === 'POST' && r.url === '/v1/traces')).toBe(true)
    const all = received.flatMap((r) => r.spans)
    const ended = all.filter((span) => (span.endTimeUnixNano ?? '0') !== '0')
    expect(new Set(ended.map((span) => span.name))).toEqual(
      new Set([
        'run 7',
        'feature 7',
        'ticket 01',
        'ticket 02',
        'step plan',
        'step implement',
        'step validate',
        'attempt 1',
      ]),
    )
    expect(ended).toHaveLength(12)
    const open = all.find((span) => span.name === 'ticket 01' && (span.endTimeUnixNano ?? '0') === '0')
    expect(ended.find((span) => span.name === 'ticket 01')?.spanId).toBe(open?.spanId)
    expect(traceOf(writer)).toEqual(lines)
  })

  it('names the service after OTEL_SERVICE_NAME, or bernard', async () => {
    const { url, received } = await endpoint()
    const bodies: string[] = []
    server?.on('request', (request) => request.on('data', (chunk: Buffer) => bodies.push(chunk.toString('utf8'))))
    for (const env of [{}, { OTEL_SERVICE_NAME: 'my-factory' }]) {
      const { tracer, shutdown } = await otlpTracer(url, { env, version: '1.2.3', refused: () => {} })
      tracer.startSpan('x').end()
      await shutdown()
    }
    expect(received).toHaveLength(2)
    expect(bodies[0]).toContain('"stringValue":"bernard"')
    expect(bodies[1]).toContain('"stringValue":"my-factory"')
    expect(bodies[1]).toContain('"stringValue":"1.2.3"')
  })
})
