import type { PromptContext, SlotTree } from './context.ts'

const REQUIRED_BRAND = Symbol.for('@theodo/bernard/required-slot')

export class SlotError extends Error {
  override name = 'SlotError'
}

export interface RequiredSlot {
  readonly [REQUIRED_BRAND]: true
}

type SlotValue = string | ((ctx: PromptContext) => string)
export type SlotDeclaration = { readonly [key: string]: SlotValue | RequiredSlot | SlotDeclaration }

type HasRequired<D> = D extends RequiredSlot
  ? true
  : D extends SlotValue
    ? false
    : true extends { [K in keyof D]: HasRequired<D[K]> }[keyof D]
      ? true
      : false

type SlotInputOf<V> = V extends RequiredSlot | SlotValue ? SlotValue : SlotsInput<V>

export type SlotsInput<D> = { [K in keyof D as HasRequired<D[K]> extends true ? K : never]: SlotInputOf<D[K]> } & {
  [K in keyof D as HasRequired<D[K]> extends true ? never : K]?: SlotInputOf<D[K]>
}

export type ResolvedSlots<D> = {
  readonly [K in keyof D]: D[K] extends RequiredSlot | SlotValue ? string : ResolvedSlots<D[K]>
}

/**
 * Declares slots: a tree whose leaves are the default text of a slot, a function of the prompt's context that returns
 * it, or `required()`. A project declares its own in `ownSlots` and fills them, as the core's, in `slots`.
 */
export function defineSlots<D extends SlotDeclaration>(declaration: D): D {
  return declaration
}

/** A slot without a default, which the project must fill in `slots`: the config fails to load without it. */
export function required(): RequiredSlot {
  return { [REQUIRED_BRAND]: true }
}

const isRequired = (value: unknown): value is RequiredSlot =>
  typeof value === 'object' && value !== null && REQUIRED_BRAND in value && value[REQUIRED_BRAND] === true

const isLeaf = (value: unknown): value is SlotValue | RequiredSlot =>
  typeof value === 'string' || typeof value === 'function' || isRequired(value)

const isSlotValue = (value: unknown): value is SlotValue => typeof value === 'string' || typeof value === 'function'

const isTree = (value: unknown): value is { readonly [key: string]: unknown } =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && !isRequired(value)

type SlotNode = { path: string; value: SlotValue } | { path: string; children: Map<string, SlotNode> }

interface Merging {
  path: string
  value: unknown
  problems: string[]
}

function valuesAt(declared: SlotDeclaration, merging: Merging): { readonly [key: string]: unknown } {
  const { path, value, problems } = merging
  if (value === undefined) {
    return {}
  }
  if (!isTree(value)) {
    problems.push(`${path || 'slots'}: expects an object of slots`)
    return {}
  }
  for (const key of Object.keys(value).filter((name) => !(name in declared))) {
    problems.push(`${path ? `${path}.` : ''}${key}: no such slot`)
  }
  return value
}

function leafAt(declaration: SlotValue | RequiredSlot, merging: Merging): SlotNode | undefined {
  const { path, value, problems } = merging
  if (isSlotValue(value)) {
    return { path, value }
  }
  if (value !== undefined) {
    problems.push(`${path}: expects text or a function returning text`)
  } else if (isRequired(declaration)) {
    problems.push(`${path}: required, and not filled`)
  } else {
    return { path, value: declaration }
  }
  return undefined
}

function merge(declared: SlotDeclaration, merging: Merging): Map<string, SlotNode> {
  const values = valuesAt(declared, merging)
  const nodes = new Map<string, SlotNode>()
  for (const [key, declaration] of Object.entries(declared)) {
    const at = { ...merging, path: merging.path ? `${merging.path}.${key}` : key, value: values[key] }
    const node = isLeaf(declaration) ? leafAt(declaration, at) : { path: at.path, children: merge(declaration, at) }
    if (node !== undefined) {
      nodes.set(key, node)
    }
  }
  return nodes
}

/** What keeps the values from fitting the declaration: a required slot left out, a key no slot has, a value of the wrong kind. */
export function slotProblems(declaration: SlotDeclaration, values: unknown): string[] {
  const problems: string[] = []
  merge(declaration, { path: '', value: values, problems })
  return problems
}

/** Whether the value is a declaration `defineSlots` takes: a tree of text, functions returning text and `required()`. */
export function isSlotDeclaration(value: unknown): value is SlotDeclaration {
  return isTree(value) && Object.values(value).every((entry) => isLeaf(entry) || isSlotDeclaration(entry))
}

interface Resolution {
  ctx: PromptContext
  memo: Map<string, string>
  reading: string[]
}

function read(node: { path: string; value: SlotValue }, resolution: Resolution): string {
  const { path, value } = node
  if (typeof value === 'string') {
    return value
  }
  const known = resolution.memo.get(path)
  if (known !== undefined) {
    return known
  }
  if (resolution.reading.includes(path)) {
    throw new SlotError(`slot ${path} reads itself: ${[...resolution.reading, path].join(' -> ')}`)
  }
  resolution.reading.push(path)
  try {
    const text = value(resolution.ctx)
    if (typeof text !== 'string') {
      throw new SlotError(`slot ${path} returns no text`)
    }
    resolution.memo.set(path, text)
    return text
  } finally {
    resolution.reading.pop()
  }
}

function tree(nodes: Map<string, SlotNode>, resolution: Resolution): SlotTree {
  const out = {}
  for (const [key, node] of nodes) {
    if ('children' in node) {
      Object.defineProperty(out, key, { enumerable: true, value: tree(node.children, resolution) })
    } else {
      Object.defineProperty(out, key, { enumerable: true, get: () => read(node, resolution) })
    }
  }
  return Object.freeze(out)
}

export function resolveSlots<D extends SlotDeclaration>(
  declaration: D,
  given: { values: unknown; ctx: Omit<PromptContext, 'slots'> },
): ResolvedSlots<D>
export function resolveSlots(
  declaration: SlotDeclaration,
  given: { values: unknown; ctx: Omit<PromptContext, 'slots'> },
): SlotTree {
  const problems: string[] = []
  const nodes = merge(declaration, { path: '', value: given.values, problems })
  if (problems.length > 0) {
    throw new SlotError(
      `The slots do not fit their declaration:\n${problems.map((problem) => `- ${problem}`).join('\n')}`,
    )
  }
  const ctx: PromptContext = { ...given.ctx, slots: {} }
  const slots = tree(nodes, { ctx, memo: new Map(), reading: [] })
  ctx.slots = slots
  return slots
}
