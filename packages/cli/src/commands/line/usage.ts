import type { ParseArgsOptionDescriptor } from 'node:util'
import { UsageError } from '#cli/answers/command-line-event.ts'
import type { Cli, FeatureCommand } from '#cli/commands/line/cli.ts'
import { COMMANDS, type Command, type CommandName, TERMINAL } from '#cli/commands/line/command-catalogue.ts'
import { OPTIONS, OPTIONS_CONFIG, type Option, type OptionName } from '#cli/commands/line/usage-options.ts'

const ENTRIES: [string, Command][] = Object.entries(COMMANDS)

const WIDTH = 110

function wrap(text: string, indent: number): string {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(' ')) {
    if (line !== '' && indent + line.length + 1 + word.length > WIDTH) {
      lines.push(line)
      line = word
    } else {
      line = line === '' ? word : `${line} ${word}`
    }
  }
  lines.push(line)
  return lines.map((each) => ' '.repeat(indent) + each).join('\n')
}

function optionLabel(name: OptionName, command: CommandName): string {
  const { short }: ParseArgsOptionDescriptor = OPTIONS_CONFIG[name]
  const { value: shared, perCommandValue }: Option = OPTIONS[name]
  const value = perCommandValue?.[command] ?? shared
  return `${short === undefined ? '    ' : `-${short}, `}--${name}${value === undefined ? '' : ` ${value}`}`
}

function optionText(name: OptionName, command: CommandName): string {
  const { text, perCommand }: Option = OPTIONS[name]
  return perCommand?.[command] ?? text
}

export function commandGuide(command: CommandName): string {
  const { synopsis, description, options }: Command = COMMANDS[command]
  const listed = [...options, 'help' as const].map(
    (name) => `  ${optionLabel(name, command)}\n${wrap(optionText(name, command), 13)}`,
  )
  return [
    `Usage:\n${synopsis.map((line) => `  ${line}`).join('\n')}`,
    wrap(description, 0),
    `Options:\n${listed.join('\n')}`,
  ].join('\n\n')
}

const HINT = 'Run `bernard <command> --help` for its guide.'

export function overview(): string {
  const width = Math.max(...ENTRIES.map(([name]) => name.length))
  const lines = ENTRIES.map(([name, { summary }]) => `  ${name.padEnd(width)}  ${summary}`)
  return [
    'Usage: bernard <command> [options]',
    lines.join('\n'),
    wrap(TERMINAL, 0),
    `  -v, --version  ${OPTIONS.version.text}`,
    HINT,
  ].join('\n\n')
}

function commandsOf(typed: string | undefined): [string, Command][] {
  return ENTRIES.filter(([name]) => name === typed || name.startsWith(`${typed} `))
}

function shortPage(heading: string, commands: [string, Command][]): string {
  const synopses = commands.flatMap(([, { synopsis }]) => synopsis).map((line) => `  ${line}`)
  return `${heading}\n\n${synopses.join('\n')}\n\nRun \`bernard ${commands[0]?.[0]} --help\` for its guide.`
}

function refusalPage(error: string, command?: string): string {
  const commands = commandsOf(command)
  return commands.length === 0 ? `✗ ${error}\n\n${overview()}` : shortPage(`✗ ${error}`, commands)
}

function distance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let row = 1; row <= a.length; row++) {
    const current = [row]
    for (let column = 1; column <= b.length; column++) {
      current[column] = Math.min(
        (previous[column] ?? 0) + 1,
        (current[column - 1] ?? 0) + 1,
        (previous[column - 1] ?? 0) + (a[row - 1] === b[column - 1] ? 0 : 1),
      )
    }
    previous = current
  }
  return previous[b.length] ?? 0
}

const CLOSE = 2

function closestCommand(typed: string): string | undefined {
  const candidates = [...new Set(ENTRIES.flatMap(([name]) => [name.split(' ')[0] ?? name, name]))]
  let closest: string | undefined
  let nearest = CLOSE + 1
  for (const candidate of candidates) {
    const gap = distance(typed, candidate)
    if (gap < nearest) {
      closest = candidate
      nearest = gap
    }
  }
  return closest
}

export function unknownCommand(typed: string): string {
  const closest = closestCommand(typed)
  const heading = `✗ unknown command "${typed}"`
  const commands = commandsOf(closest)
  if (closest === undefined || commands.length === 0) {
    return `${heading}\n\n${overview()}`
  }
  const only = commands.length === 1 ? commands[0]?.[0] : undefined
  if ((only ?? closest) === typed) {
    return shortPage(heading, commands)
  }
  return shortPage(`${heading}. Did you mean "${only ?? closest}"?`, commands)
}

/** Refuses a malformed command line: the entry point prints it with the command's synopsis. */
export function usage(error: string): never {
  throw new UsageError(error)
}

/** Prints a malformed command line's refusal with its command's synopsis, or the overview, and exits. */
export function printUsage(error: string, command?: string): never {
  console.error(refusalPage(error, command))
  process.exit(2)
}

export function checkFeatureFlags({ values }: Cli, command: FeatureCommand): void {
  if (values.out !== undefined) {
    usage(`bernard ${command} takes no --out: the project's telemetry keeps its runs, \`bernard view\` shows them`)
  }
  if (command === 'resume' && values.fresh) {
    usage('bernard resume carries the records on: --fresh belongs to bernard run')
  }
  if (command === 'run' && values.ticket !== undefined && !values.fresh) {
    usage(
      'bernard run takes --ticket with --fresh only: it starts that ticket afresh. bernard resume -t sends an event',
    )
  }
  if (command === 'resume' && values.pipeline !== undefined) {
    usage('bernard resume takes no --pipeline: the feature resumes on the pipeline its record names')
  }
  if (values.foreground && values.forward !== undefined) {
    usage(`bernard ${command} forwards no variable in the foreground: --forward belongs to a run session`)
  }
  if (command === 'run' && values['restart-attached']) {
    usage('bernard run takes no --restart-attached: it restarts a step a stopped run left, which bernard resume does')
  }
}
