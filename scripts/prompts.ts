// Interactive prompts shared by the repo scripts. A cancelled prompt ends the script with the given message.
import { cancel, outro, select, text } from '@clack/prompts'

export type Choice = { value: string; label: string; hint?: string }

export async function choose(
  message: string,
  { choices, onCancel }: { choices: Choice[]; onCancel: string },
): Promise<string> {
  const answer = await select({ message, options: choices })
  return orExit(answer, onCancel)
}

export async function ask(
  message: string,
  { validate, onCancel }: { validate: (value: string) => string | undefined; onCancel: string },
): Promise<string> {
  const answer = await text({ message, validate: (value: string | undefined) => validate(value ?? '') })
  return orExit(answer, onCancel)
}

export function done(message: string): void {
  outro(message)
}

export function fail(message: string): never {
  process.stderr.write(`✗ ${message}\n`)
  process.exit(1)
}

function orExit(answer: string | symbol, onCancel: string): string {
  if (typeof answer === 'string') {
    return answer
  }
  cancel(onCancel)
  process.exit(0)
}
