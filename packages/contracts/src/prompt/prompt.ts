import { z } from 'zod'
import type { PromptContext, SlotTree } from './context.ts'
import type { Subagent } from './subagent.ts'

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

/**
 * The instructions of an agent step, a skill or a subagent, as `definePrompt` builds them from their params. A run
 * records its params, never its text: the text is written from the prompt's context when the session starts.
 */
export interface Prompt<S extends SlotTree = SlotTree> {
  readonly [PROMPT_BRAND]: 'Prompt'
  readonly params: PromptParams
  /** The same prompt with more params, which its schema checks. */
  with(params: PromptParams): Prompt<S>
  text(ctx: PromptContext<S>): string
  toJSON(): PromptRecord
}

type PromptCall<Schema extends z.ZodType<PromptParams>, S extends SlotTree> =
  Record<never, never> extends z.input<Schema>
    ? (params?: z.input<Schema>) => Prompt<S>
    : (params: z.input<Schema>) => Prompt<S>

/**
 * Declares a prompt: the Zod schema of its params, and the function that writes its text from the params and the
 * prompt's context (`slots`, `harness`, `project`, `paths`). It returns the function a pipeline or a skill calls with
 * the params, which the schema checks when the config loads.
 *
 * @example
 * const triage = definePrompt(z.strictObject({ label: z.string() }), ({ label }, { project }) =>
 *   `Triage the issues of ${project.name} labelled ${label}.`)
 */
export function definePrompt<Schema extends z.ZodType<PromptParams>, S extends SlotTree = SlotTree>(
  schema: Schema,
  render: (params: z.output<Schema>, ctx: PromptContext<S>) => string,
): PromptCall<Schema, S> {
  const build = (input: unknown): Prompt<S> => {
    const parsed = schema.parse(input)
    return {
      [PROMPT_BRAND]: 'Prompt',
      params: parsed,
      with: (more) => build({ ...Object(input), ...more }),
      text: (ctx) => render(parsed, ctx),
      toJSON: () => ({ params: jsonOf(parsed) }),
    }
  }
  return (params?: z.input<Schema>): Prompt<S> => build(params ?? {})
}

export function freeText(text: string): Prompt {
  return {
    [PROMPT_BRAND]: 'Prompt',
    params: {},
    with: () => {
      throw new Error('it is free text, which takes no params')
    },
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

export const isLivePrompt = (value: unknown): value is Prompt => typeof value !== 'string' && isPrompt(value)

export const isSubagent = (value: unknown): value is Subagent =>
  typeof value === 'object' &&
  value !== null &&
  'name' in value &&
  typeof value.name === 'string' &&
  'description' in value &&
  typeof value.description === 'string' &&
  'prompt' in value &&
  isLivePrompt(value.prompt)

export function toPrompt<S extends SlotTree>(prompt: Prompt<S> | string): Prompt<S> {
  return typeof prompt === 'string' ? freeText(prompt) : prompt
}

export function promptRecord(prompt: Prompt | string): PromptRecord {
  return toPrompt(prompt).toJSON()
}
