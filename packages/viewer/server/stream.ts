import type { ServerResponse } from 'node:http'

const KEEP_ALIVE_MS = 15_000

/**
 * Streams a run's stream as server-sent events, one JSON string per line, as the telemetry follows it: its lines so
 * far, then each one appended, until the viewer leaves. Every connection starts from the top, reconnections included.
 */
export async function serveLines(response: ServerResponse, lines: AsyncIterable<string>): Promise<void> {
  response.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
  })
  response.write(': tailing\n\n')
  const keepAlive = setInterval(() => response.write(': ping\n\n'), KEEP_ALIVE_MS)
  response.on('close', () => clearInterval(keepAlive))
  try {
    for await (const line of lines) {
      response.write(`data: ${JSON.stringify(line)}\n\n`)
    }
  } finally {
    clearInterval(keepAlive)
  }
}
