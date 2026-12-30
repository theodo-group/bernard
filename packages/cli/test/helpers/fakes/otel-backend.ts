import { createServer } from 'node:http'
import type { Subscribe } from '@bernard/testing/waits'

interface Span {
  name: string
  spanId: string
  parentSpanId?: string
  endTimeUnixNano?: string
  status?: { code?: number; message?: string }
  attributes?: { key: string; value: { stringValue?: string; boolValue?: boolean } }[]
}

interface Body {
  resourceSpans: { scopeSpans: { spans: Span[] }[] }[]
}

interface Endpoint {
  url: string
  requests: { method: string | undefined; url: string | undefined }[]
  spans: Span[]
  /** Tells each request it took. */
  subscribe: Subscribe
  close: () => void
}

/**
 * A local OTLP backend: every request it takes, and the spans of every body it could read. It closes with the test
 * that opened it, which concurrent tests each do on their own context.
 */
export async function endpoint(
  onFinished: (teardown: () => void) => void,
  { status = 200 }: { status?: number } = {},
): Promise<Endpoint> {
  const requests: Endpoint['requests'] = []
  const spans: Span[] = []
  const listeners = new Set<() => void>()
  const server = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => {
      requests.push({ method: request.method, url: request.url })
      const body: Body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      spans.push(...body.resourceSpans.flatMap((r) => r.scopeSpans.flatMap((scope) => scope.spans)))
      response.statusCode = status
      response.setHeader('content-type', 'application/json')
      response.end('{}')
      for (const changed of listeners) {
        changed()
      }
    })
  })
  onFinished(() => {
    server.closeAllConnections()
    server.close()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (address === null || address === undefined || typeof address === 'string') {
    throw new Error('no address')
  }
  return {
    url: `http://127.0.0.1:${address.port}`,
    requests,
    spans,
    subscribe: (changed) => {
      listeners.add(changed)
      return () => listeners.delete(changed)
    },
    close: () => {
      server.closeAllConnections()
      server.close()
    },
  }
}

export const ended = (spans: Span[]) => spans.filter((span) => (span.endTimeUnixNano ?? '0') !== '0')
export const names = (spans: Span[]) => new Set(ended(spans).map((span) => span.name))

/** The spans the backend saw opened, and never saw end: a run that closes its trace leaves none. */
export const leftOpen = (spans: Span[]): string[] => {
  const closed = new Set(ended(spans).map((span) => span.spanId))
  return spans.filter((span) => !closed.has(span.spanId)).map((span) => span.name)
}

export const attribute = (span: Span | undefined, key: string) => span?.attributes?.find((a) => a.key === key)?.value
