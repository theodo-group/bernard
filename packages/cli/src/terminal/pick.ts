import { createInterface } from 'node:readline/promises'
import { autocomplete, cancel, isCancel, type Option, select, text } from '@clack/prompts'

export type Choice<Value> = Option<Value>

export function interactive(): boolean {
  return process.stdin.isTTY === true && process.stdout.isTTY === true
}

export async function pick<Value>(message: string, choices: Choice<Value>[]): Promise<Value> {
  return settled<Value>(
    await autocomplete({
      message,
      options: choices,
      maxItems: 12,
      // Enter on a filter that matches nothing submits no value.
      validate: (value) => (value === undefined ? 'Pick one of the list' : undefined),
    }),
  )
}

export type Choose = <Value extends string>(
  message: string,
  choices: { value: Value; label: string; hint?: string }[],
) => Promise<Value>

export const choose: Choose = async (message, choices) => {
  const picked = settled<string>(
    await select<string>({
      message,
      options: choices.map(({ value, label, hint }) => ({ value, label, ...(hint !== undefined && { hint }) })),
    }),
  )
  const chosen = choices.find(({ value }) => value === picked)
  if (chosen === undefined) {
    throw new Error(`${picked} is none of the choices`)
  }
  return chosen.value
}

export async function enter(
  message: string,
  options: { placeholder?: string; defaultValue?: string } = {},
): Promise<string> {
  const answer = settled<string>(
    await text({
      message,
      ...options,
      validate: (value) =>
        (value ?? '').trim() === '' && options.defaultValue === undefined ? 'An answer is needed' : undefined,
    }),
  )
  return answer.trim()
}

function settled<Value>(answer: Value | symbol): Value {
  if (isCancel(answer) || typeof answer === 'symbol') {
    cancel('Cancelled')
    process.exit(130)
  }
  return answer
}

export async function ask(question: string): Promise<boolean> {
  return /^(y|yes)?$/i.test((await prompt(question)).trim())
}

async function prompt(question: string): Promise<string> {
  const terminal = createInterface({ input: process.stdin, output: process.stdout })
  const answer = await terminal.question(question)
  terminal.close()
  return answer
}
