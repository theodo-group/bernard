import { z } from 'zod'

export class UnparsableError extends Error {}

export function parseJson<Schema extends z.ZodType>(
  schema: Schema,
  source: { text: string; file: string },
): z.output<Schema> {
  const { text, file } = source
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (error) {
    throw new UnparsableError(`${file} is not JSON: ${error instanceof Error ? error.message : String(error)}`)
  }
  const parsed = schema.safeParse(value)
  if (!parsed.success) {
    throw new UnparsableError(`${file} does not parse:\n${z.prettifyError(parsed.error)}`)
  }
  return parsed.data
}
