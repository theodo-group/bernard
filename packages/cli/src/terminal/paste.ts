const PASTE_ON = '\x1b[?2004h'
const PASTE_OFF = '\x1b[?2004l'
const PASTE_START = '\x1b[200~'
const PASTE_END = '\x1b[201~'

type DataListener = (chunk: Buffer | string) => void

export interface PasteTerminal {
  input: {
    on: (event: 'data', listener: DataListener) => unknown
    off: (event: 'data', listener: DataListener) => unknown
    resume: () => unknown
    pause: () => unknown
    setRawMode: (raw: boolean) => unknown
  }
  output: { write: (text: string) => unknown }
  cancel: () => void
}

const processTerminal: PasteTerminal = {
  input: process.stdin,
  output: process.stdout,
  cancel: () => process.exit(130),
}

interface Typing {
  answer: string
  pasting: boolean
}

type Ended = 'submit' | 'cancel'

function paste(typing: Typing, { text, output }: { text: string; output: PasteTerminal['output'] }): void {
  typing.answer += text
  output.write(text.replace(/[\r\n]+/g, ''))
}

function continuePaste(typing: Typing, { text, output }: { text: string; output: PasteTerminal['output'] }) {
  const end = text.indexOf(PASTE_END)
  paste(typing, { text: end === -1 ? text : text.slice(0, end), output })
  if (end === -1) {
    return undefined
  }
  typing.pasting = false
  return text.slice(end + PASTE_END.length)
}

function type(
  typing: Typing,
  { typed, output }: { typed: string; output: PasteTerminal['output'] },
): Ended | undefined {
  for (const char of typed) {
    if (char === '\x1b') {
      break
    }
    if (char === '\r' || char === '\n' || char === '\x04') {
      return 'submit'
    }
    if (char === '\x03') {
      return 'cancel'
    }
    if (char === '\x7f' || char === '\b') {
      erase(typing, output)
    } else if (char >= ' ') {
      typing.answer += char
      output.write(char)
    }
  }
  return undefined
}

function erase(typing: Typing, output: PasteTerminal['output']): void {
  if (typing.answer !== '') {
    typing.answer = typing.answer.slice(0, -1)
    output.write('\b \b')
  }
}

function feed(
  typing: Typing,
  { chunk, output }: { chunk: string; output: PasteTerminal['output'] },
): Ended | undefined {
  let text = chunk
  while (text !== '') {
    if (typing.pasting) {
      const rest = continuePaste(typing, { text, output })
      if (rest === undefined) {
        return undefined
      }
      text = rest
      continue
    }
    const start = text.indexOf(PASTE_START)
    const typed = start === -1 ? text : text.slice(0, start)
    // A terminal without bracketed paste sends a paste as one chunk: its line breaks are part of the answer.
    if (start === -1 && typed.length > 1 && !typed.startsWith('\x1b')) {
      paste(typing, { text: typed, output })
      return undefined
    }
    const ended = type(typing, { typed, output })
    if (ended !== undefined || start === -1) {
      return ended
    }
    typing.pasting = true
    text = text.slice(start + PASTE_START.length)
  }
  return undefined
}

// Unusual pattern: raw mode with the terminal's bracketed paste, so that a paste holding line breaks, such as a token
// wrapped where it was copied, stays one answer. Only Enter typed on its own submits it.
export function askPasting(question: string, terminal: PasteTerminal = processTerminal): Promise<string> {
  const { input, output } = terminal
  return new Promise((resolve) => {
    const typing: Typing = { answer: '', pasting: false }
    const finish = (then: () => void) => {
      input.off('data', onData)
      input.setRawMode(false)
      input.pause()
      output.write(`${PASTE_OFF}\n`)
      then()
    }
    const onData = (chunk: Buffer | string) => {
      const ended = feed(typing, { chunk: chunk.toString(), output })
      if (ended === 'submit') {
        finish(() => resolve(typing.answer))
      } else if (ended === 'cancel') {
        finish(terminal.cancel)
      }
    }
    output.write(`${question}${PASTE_ON}`)
    input.setRawMode(true)
    input.resume()
    input.on('data', onData)
  })
}
