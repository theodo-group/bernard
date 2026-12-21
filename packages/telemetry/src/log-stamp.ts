const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z /

const TIME_LENGTH = 24

export const stampLine = (line: string, at: Date = new Date()): string => `${at.toISOString()} ${line}`

export function splitStamp(line: string): { at?: string; line: string } {
  return STAMP.test(line) ? { at: line.slice(0, TIME_LENGTH), line: line.slice(TIME_LENGTH + 1) } : { line }
}
