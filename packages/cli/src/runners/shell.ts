import type { Exec } from '#cli/processes/process.ts'

export interface ShellOptions {
  signal?: AbortSignal
  timeout?: number
  onOutput?: (chunk: string) => void
  uncapped?: boolean
}

export type Shell = (script: string, options?: ShellOptions) => Promise<Exec>

export const quote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`

/** A command-line word as the shell reads it back. A placeholder, such as `<dir>`, is for the reader to replace. */
export const quoteForReading = (word: string) => (/^([\w./:=@,+-]+|<[\w-]+>)$/.test(word) ? word : quote(word))

/** A word a session chose, as the shell reads it back: never a placeholder, which would redirect when pasted. */
export const quoteValue = (word: string) => (/^[\w./:=@,+-]+$/.test(word) ? word : quote(word))
