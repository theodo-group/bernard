import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { askPasting, type PasteTerminal } from './paste.ts'

function terminal() {
  const input = Object.assign(new EventEmitter(), { resume: vi.fn(), pause: vi.fn(), setRawMode: vi.fn() })
  const written: string[] = []
  const cancel = vi.fn()
  const fake: PasteTerminal = { input, output: { write: (text: string) => written.push(text) }, cancel }
  const send = (...chunks: string[]) => {
    for (const chunk of chunks) {
      input.emit('data', Buffer.from(chunk))
    }
  }
  return { fake, send, written, cancel, input }
}

describe('an answer that may be pasted', () => {
  it('keeps a bracketed paste whole across its line breaks, until Enter', async () => {
    const { fake, send } = terminal()
    const answer = askPasting('Token: ', fake)
    send('\x1b[200~sk-ant-oat01-ab\r\n   cd\x1b[201~', '\r')
    expect(await answer).toBe('sk-ant-oat01-ab\r\n   cd')
  })

  it('keeps a paste split over several chunks', async () => {
    const { fake, send } = terminal()
    const answer = askPasting('Token: ', fake)
    send('\x1b[200~sk-ant-', 'oat01\n-x', 'y\x1b[201~\r')
    expect(await answer).toBe('sk-ant-oat01\n-xy')
  })

  it('keeps the line breaks of a paste from a terminal without bracketed paste', async () => {
    const { fake, send } = terminal()
    const answer = askPasting('Token: ', fake)
    send('sk-ant-oat01-ab\n  cd', '\r')
    expect(await answer).toBe('sk-ant-oat01-ab\n  cd')
  })

  it('takes typed keys, with backspace, and ignores arrow keys', async () => {
    const { fake, send } = terminal()
    const answer = askPasting('Save? ', fake)
    send('n', 'o', '\x7f', '\x1b[D', '\r')
    expect(await answer).toBe('n')
  })

  it('turns bracketed paste and raw mode on while it asks, and off once answered', async () => {
    const { fake, send, written, input } = terminal()
    const answer = askPasting('Token: ', fake)
    expect(written[0]).toBe('Token: \x1b[?2004h')
    send('\r')
    await answer
    expect(written.at(-1)).toBe('\x1b[?2004l\n')
    expect(input.setRawMode.mock.calls).toEqual([[true], [false]])
  })

  it('cancels on Ctrl-C', () => {
    const { fake, send, cancel } = terminal()
    void askPasting('Token: ', fake)
    send('\x03')
    expect(cancel).toHaveBeenCalled()
  })
})
