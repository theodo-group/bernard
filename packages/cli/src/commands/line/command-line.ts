import { parseArgs } from 'node:util'
import { printUsage } from './usage.ts'
import { OPTIONS_CONFIG } from './usage-options.ts'

const GROUPS: Record<string, string[]> = {
  coder: ['up'],
  optimise: ['digest', 'scope', 'tickets'],
  maintenance: ['scope'],
  interventions: ['export'],
}

export function commandOf(positionals: string[]): { command: string | undefined; operands: string[] } {
  const [first, second] = positionals
  if (first !== undefined && second !== undefined && GROUPS[first]?.includes(second)) {
    return { command: `${first} ${second}`, operands: positionals.slice(2) }
  }
  return { command: first, operands: positionals.slice(1) }
}

export function parseCommandLine(args?: string[]) {
  try {
    return parseArgs({
      ...(args !== undefined && { args }),
      allowPositionals: true,
      options: OPTIONS_CONFIG,
    })
  } catch (error) {
    // parseArgs throws only on a malformed command line: unknown option, missing value.
    if (!(error instanceof TypeError)) {
      throw error
    }
    const { positionals } = parseArgs({
      ...(args !== undefined && { args }),
      allowPositionals: true,
      strict: false,
      options: OPTIONS_CONFIG,
    })
    return printUsage(error.message, commandOf(positionals).command)
  }
}

export type Values = ReturnType<typeof parseCommandLine>['values']
