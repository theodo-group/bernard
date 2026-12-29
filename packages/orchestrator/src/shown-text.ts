export const CONTROL_OR_FORMAT = /[\p{Cc}\p{Cf}]/gu

export const spelledOut = (text: string) =>
  text.replace(CONTROL_OR_FORMAT, (char) => `\\u${(char.codePointAt(0) ?? 0).toString(16).padStart(4, '0')}`)

// Warning: a session chooses its file names: printed as it is, one may forge a line of the terminal a human decides from.
export const shownPath = (path: string) => spelledOut(path)

// Warning: a session writes its errors, reasons and decisions: printed as written, a line break forges a line of the
// terminal a human decides from, and an escape sequence hides others.
export const shownProse = (text: string) => spelledOut(text.replace(/\s+/g, ' ').trim())
