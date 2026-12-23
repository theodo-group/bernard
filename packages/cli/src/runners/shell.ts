import type { Exec } from '#cli/processes/process.ts'

export interface ShellOptions {
  signal?: AbortSignal
  timeout?: number
  onOutput?: (chunk: string) => void
  uncapped?: boolean
}

export type Shell = (script: string, options?: ShellOptions) => Promise<Exec>

export const quote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`
