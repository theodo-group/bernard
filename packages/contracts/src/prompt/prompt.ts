import { z } from 'zod'
import type { PromptContext, SlotTree } from './context.ts'

const PROMPT_BRAND = Symbol.for('@theodo/bernard/prompt')

type Json = string | number | boolean | null | Json[] | { [key: string]: Json }
type JsonInput = string | number | boolean | null | JsonInput[] | { [key: string]: JsonInput | undefined }
export type PromptParams = { [key: string]: JsonInput | undefined }

const jsonOf = (value: JsonInput): Json => {
  if (Array.isArray(value)) {
    return value.map(jsonOf)
  }
  if (typeof value !== 'object' || value === null) {
    return value
  }
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, entry]) => (entry === undefined ? [] : [[key, jsonOf(entry)]])),
  )
}

export const PromptRecordSchema = z.union([
  z.strictObject({ params: z.json() }),
  z.strictObject({ freeText: z.literal(true) }),
])
export type PromptRecord = z.infer<typeof PromptRecordSchema>

export interface Prompt<S extends SlotTree = SlotTree> {
  readonly [PROMPT_BRAND]: 'Prompt'
  readonly params: PromptParams
  text(ctx: PromptContext<S>): string
  toJSON(): PromptRecord
}

type PromptCall<Schema extends z.ZodType<PromptParams>, S extends SlotTree> =
  Record<never, never> extends z.input<Schema>
    ? (params?: z.input<Schema>) => Prompt<S>
    : (params: z.input<Schema>) => Prompt<S>

export function definePrompt<Schema extends z.ZodType<PromptParams>, S extends SlotTree = SlotTree>(
  schema: Schema,
  render: (params: z.output<Schema>, ctx: PromptContext<S>) => string,
): PromptCall<Schema, S> {
  return (params?: z.input<Schema>): Prompt<S> => {
    const parsed = schema.parse(params ?? {})
    return {
      [PROMPT_BRAND]: 'Prompt',
      params: parsed,
      text: (ctx) => render(parsed, ctx),
      toJSON: () => ({ params: jsonOf(parsed) }),
    }
  }
}

export function freeText(text: string): Prompt {
  return {
    [PROMPT_BRAND]: 'Prompt',
    params: {},
    text: () => text,
    toJSON: () => ({ freeText: true }),
  }
}

export function isPrompt(value: unknown): value is Prompt | string {
  return (
    typeof value === 'string' ||
    (typeof value === 'object' && value !== null && PROMPT_BRAND in value && value[PROMPT_BRAND] === 'Prompt')
  )
}

export function toPrompt<S extends SlotTree>(prompt: Prompt<S> | string): Prompt<S> {
  return typeof prompt === 'string' ? freeText(prompt) : prompt
}

export function promptRecord(prompt: Prompt | string): PromptRecord {
  return toPrompt(prompt).toJSON()
}
