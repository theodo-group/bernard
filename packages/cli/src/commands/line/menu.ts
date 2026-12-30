import { COMMANDS } from '#cli/commands/line/command-catalogue.ts'
import type { Choice } from '#cli/terminal/pick.ts'
import { usage } from './usage.ts'

export const MENU: Choice<string>[] = (
  ['run', 'resume', 'status', 'attach', 'view', 'sync', 'pipeline', 'slots', 'init', 'coder up'] as const
).map((name) => ({ value: name, label: name, hint: COMMANDS[name].summary }))

const FEATURE_COMMANDS = ['run', 'resume', 'block', 'attach', 'status']

const operandKind = (command: string) => {
  if (FEATURE_COMMANDS.includes(command)) {
    return 'feature'
  }
  return command === 'slots' ? 'slot' : undefined
}

/** The one operand a command takes, a feature or a slot, when the command line gives it. More is a usage error. */
export function operandOf(command: string, operands: string[]): string | undefined {
  const kind = operandKind(command)
  if (operands.length > (kind === undefined ? 0 : 1)) {
    usage(`bernard ${command} takes ${kind === undefined ? 'no operand' : `one ${kind}`}: ${operands.join(' ')}`)
  }
  return operands[0]
}
