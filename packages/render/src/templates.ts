import Handlebars from 'handlebars'
import type { SourceFile } from './sources.ts'

export class RenderError extends Error {
  override name = 'RenderError'
}

/** Variables every template can use (see core/README.md). */
export interface RenderContext {
  project: { name: string; language: string }
  paths: { features: string; scratch: string }
  harness: { name: string; skillsDir: string; subagentTool: string; contextFile: string }
}

const COMPILE_OPTIONS = {
  strict: true,
  noEscape: true,
  knownHelpers: { slot: true },
  knownHelpersOnly: true,
} as const

type Node = { type: string; [key: string]: unknown }

const isNode = (value: unknown): value is Node =>
  typeof value === 'object' && value !== null && 'type' in value && typeof value.type === 'string'

const slotNameOf = (node: Node, file: SourceFile): string => {
  if (node.type !== 'BlockStatement') {
    throw new RenderError(`${file.label}: a slot must be a block: {{#slot "name"}}default{{/slot}}`)
  }
  const name = Array.isArray(node.params) ? node.params[0] : undefined
  if (!isNode(name) || name.type !== 'StringLiteral' || typeof name.value !== 'string') {
    throw new RenderError(`${file.label}: a slot name must be a string literal`)
  }
  return name.value
}

const collectSlots = (node: unknown, { file, slots }: { file: SourceFile; slots: string[] }): void => {
  if (!isNode(node)) {
    return
  }
  if (node.type === 'Program') {
    for (const child of Array.isArray(node.body) ? node.body : []) {
      collectSlots(child, { file, slots })
    }
    return
  }
  if (!isNode(node.path) || node.path.original !== 'slot') {
    if (node.type === 'BlockStatement') {
      collectSlots(node.program, { file, slots })
      collectSlots(node.inverse, { file, slots })
    }
    return
  }
  slots.push(slotNameOf(node, file))
  collectSlots(node.program, { file, slots })
}

/** Names of every `{{#slot "…"}}` a template declares. Rejects a slot that is not a block. */
export function declaredSlots(file: SourceFile): string[] {
  const slots: string[] = []
  try {
    collectSlots(Handlebars.parse(file.content), { file, slots })
  } catch (error) {
    if (error instanceof RenderError) {
      throw error
    }
    throw new RenderError(`${file.label}: ${messageOf(error)}`)
  }
  return slots
}

/** A Handlebars environment holding the fragments as partials and the overlay's slot contents. */
export function createRenderer(fragments: Map<string, SourceFile>, slots: Map<string, SourceFile>) {
  const hb = Handlebars.create()

  for (const [name, fragment] of fragments) {
    hb.registerPartial(name, hb.compile(fragment.content, COMPILE_OPTIONS))
  }

  // biome-ignore lint/complexity/useMaxParams: Handlebars fixes this signature
  hb.registerHelper('slot', function (this: unknown, name: unknown, options: Handlebars.HelperOptions) {
    const slot = typeof name === 'string' ? slots.get(name) : undefined
    if (!options.fn) {
      throw new RenderError('a slot must be a block')
    }
    if (!slot) {
      return options.fn(this)
    }
    return run(slot, options.data.root)
  })

  function run(file: SourceFile, context: RenderContext): string {
    try {
      return hb.compile(file.content, COMPILE_OPTIONS)(context)
    } catch (error) {
      throw new RenderError(`${file.label}: ${messageOf(error)}`)
    }
  }

  return { render: run }
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))
