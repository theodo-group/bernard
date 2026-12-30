/// <reference lib="dom" />
import { idle, untilInMemory } from '@bernard/testing/waits'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { followTail, type Tail } from '#viewer/src/run/follow-tail.ts'

class FakeEventSource {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSED = 2
  static last: FakeEventSource
  readyState = FakeEventSource.CONNECTING
  onopen: (() => void) | null = null
  onerror: (() => void) | null = null
  onmessage: ((message: { data: string }) => void) | null = null
  url: string
  constructor(url: string) {
    this.url = url
    FakeEventSource.last = this
  }
  close() {
    this.readyState = FakeEventSource.CLOSED
  }
  fail(readyState: number) {
    this.readyState = readyState
    this.onerror?.()
  }
}

describe('followTail', () => {
  let tails: Tail<string>[]
  let fetchMock: ReturnType<typeof vi.fn>
  const last = () => tails.at(-1)
  const follow = () => followTail('/api/runs/r/trace', { parse: (line) => line, onChange: (tail) => tails.push(tail) })

  beforeEach(() => {
    tails = []
    fetchMock = vi.fn()
    vi.stubGlobal('EventSource', FakeEventSource)
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => {
      queueMicrotask(callback)
      return 1
    })
    vi.stubGlobal('cancelAnimationFrame', () => {})
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each([
    {
      name: 'a 404 with an error',
      answer: () => Response.json({ error: 'no such run' }, { status: 404 }),
      failure: 'no such run',
    },
    {
      name: 'a 500 with a body that is not JSON',
      answer: () => new Response('boom', { status: 500 }),
      failure: 'HTTP 500',
    },
  ])('sets failure from $name on a closed stream', async ({ answer, failure }) => {
    fetchMock.mockResolvedValue(answer())
    follow()
    FakeEventSource.last.fail(FakeEventSource.CLOSED)
    await untilInMemory(() => last()?.failure !== undefined)
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      '/api/runs/r/trace',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    )
    expect(last()).toMatchObject({ failure, connected: false })
  })

  it('sets no failure when the refetch answers 200', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 200 }))
    follow()
    FakeEventSource.last.fail(FakeEventSource.CLOSED)
    await idle()
    expect(last()).toEqual({ items: [], connected: false, failure: undefined })
  })

  it('sets the message of a fetch that throws', async () => {
    fetchMock.mockRejectedValue(new Error('network down'))
    follow()
    FakeEventSource.last.fail(FakeEventSource.CLOSED)
    await untilInMemory(() => last()?.failure !== undefined)
    expect(last()?.failure).toBe('network down')
  })

  it('keeps the items and fetches nothing while the browser reconnects, then restarts empty', async () => {
    follow()
    const source = FakeEventSource.last
    source.onopen?.()
    source.onmessage?.({ data: JSON.stringify('a') })
    await idle()
    expect(last()?.items).toEqual(['a'])
    source.fail(FakeEventSource.CONNECTING)
    await idle()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(last()).toEqual({ items: ['a'], connected: false, failure: undefined })
    source.onopen?.()
    await idle()
    expect(last()).toEqual({ items: [], connected: true, failure: undefined })
  })

  it('is connected with no item and no failure when a connection opens silently', async () => {
    follow()
    FakeEventSource.last.onopen?.()
    await idle()
    expect(last()).toEqual({ items: [], connected: true, failure: undefined })
  })

  it('sets nothing from a fetch answered after stop', async () => {
    let answer: (response: Response) => void = () => {}
    fetchMock.mockReturnValue(new Promise<Response>((resolve) => (answer = resolve)))
    const stop = follow()
    FakeEventSource.last.fail(FakeEventSource.CLOSED)
    await idle()
    const seen = tails.length
    stop()
    answer(Response.json({ error: 'no such run' }, { status: 404 }))
    await idle()
    expect(tails).toHaveLength(seen)
    expect(last()?.failure).toBeUndefined()
  })
})
