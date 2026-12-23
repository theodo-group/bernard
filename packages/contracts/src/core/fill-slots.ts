import type { coreSlots } from '#contracts/core/slots.ts'
import type { SlotDeclaration, SlotsInput } from '#contracts/prompt/slots.ts'

type Fillable<OwnSlots> = NoInfer<SlotsInput<typeof coreSlots & OwnSlots>>

/**
 * Typed helper for `.factory/slots.ts`: the text the project puts in the slots its prompts share. A value is text, or a
 * function of the prompt's context (`slots`, `harness`, `forge`, `project`, `paths`) that returns it. A slot left out keeps its
 * default. `bernard slots` lists each one, with its default and the prompts that read it. A project with slots of its
 * own gives their declaration as the second argument.
 *
 * @example
 * export const slots = fillSlots({
 *   checks: { command: '`pnpm check`, which runs the linter, the type-checker and the unit tests.' },
 *   context: { sources: ({ harness }) => `- \`${harness.contextFile}\`: the conventions.` },
 * })
 */
export function fillSlots<OwnSlots extends SlotDeclaration = Record<never, never>>(
  slots: Fillable<OwnSlots>,
  _ownSlots?: OwnSlots,
): Fillable<OwnSlots> {
  return slots
}
