import { COMMANDS } from '#cli/commands/command-catalogue.ts'
import type { Choice } from '#cli/pick.ts'

export const MENU: Choice<string>[] = (
  ['run', 'resume', 'status', 'attach', 'view', 'sync', 'pipeline', 'init', 'coder up'] as const
).map((name) => ({ value: name, label: name, hint: COMMANDS[name].summary }))

export const FEATURE_COMMANDS = ['run', 'resume', 'block', 'attach', 'status']
