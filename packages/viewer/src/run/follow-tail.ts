export interface Tail<T> {
  items: T[]
  /** The connection is open: the file is followed live. */
  connected: boolean
  failure?: string | undefined
}

export const neverLast = () => false

const failureOf = async (url: string, signal: AbortSignal): Promise<string | undefined> => {
  try {
    const response = await fetch(url, { signal })
    if (response.ok) {
      await response.body?.cancel()
      return undefined
    }
    const body: unknown = await response.json().catch(() => undefined)
    const error = typeof body === 'object' && body !== null && 'error' in body ? body.error : undefined
    return typeof error === 'string' ? error : `HTTP ${response.status}`
  } catch (error) {
    return signal.aborted ? undefined : error instanceof Error ? error.message : String(error)
  }
}

/**
 * Follows a file the API tails as server-sent events: its whole content, then each line appended to it.
 * The API resends the whole file on every connection, so a reconnection starts over. Lines that `parse`
 * rejects are skipped. Updates are batched once per frame. Returns what stops it.
 */
export function followTail<T>(
  url: string,
  {
    parse,
    isLast = neverLast,
    onChange,
  }: { parse: (line: string) => T | undefined; isLast?: (item: T) => boolean; onChange: (tail: Tail<T>) => void },
): () => void {
  let items: T[] = []
  let connected = false
  let failure: string | undefined
  let frame = 0
  const flush = () => {
    frame ||= requestAnimationFrame(() => {
      frame = 0
      onChange({ items: [...items], connected, failure })
    })
  }
  const aborter = new AbortController()
  const source = new EventSource(url)
  source.onopen = () => {
    items = []
    connected = true
    failure = undefined
    flush()
  }
  source.onerror = () => {
    connected = false
    flush()
    if (source.readyState !== EventSource.CLOSED || aborter.signal.aborted) {
      return
    }
    void failureOf(url, aborter.signal).then((reason) => {
      if (reason === undefined || aborter.signal.aborted) {
        return
      }
      failure = reason
      flush()
    })
  }
  source.onmessage = (message: MessageEvent<string>) => {
    const line: unknown = JSON.parse(message.data)
    const item = typeof line === 'string' ? parse(line) : undefined
    if (item === undefined) {
      return
    }
    items.push(item)
    // Nothing follows the last item: the connection, one of the few a browser keeps per server, is let go.
    if (isLast(item)) {
      source.close()
      connected = false
    }
    flush()
  }
  return () => {
    aborter.abort()
    source.close()
    cancelAnimationFrame(frame)
  }
}
