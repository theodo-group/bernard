const LONG_TEXT = 80

type HandoffLeaf =
  | { kind: 'text'; text: string }
  | { kind: 'flag'; value: boolean }
  | { kind: 'value'; text: string }
  | { kind: 'link'; url: string }
  | { kind: 'empty' }

export type HandoffContainer = { size: number; folded: boolean } & (
  | { kind: 'fields'; fields: HandoffField[] }
  | { kind: 'table'; columns: string[]; rows: HandoffNode[][] }
  | { kind: 'list'; items: HandoffNode[] }
)

export type HandoffNode = HandoffLeaf | HandoffContainer

interface HandoffField {
  key: string
  node: HandoffNode
}

const HTTP_SCHEME = /^https?:\/\//

const isWebUrl = (value: string) => {
  if (!HTTP_SCHEME.test(value) || /\s/.test(value)) {
    return false
  }
  try {
    return new URL(value).host !== ''
  } catch {
    return false
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isContainer(node: HandoffNode): node is HandoffContainer {
  return node.kind === 'fields' || node.kind === 'table' || node.kind === 'list'
}

const sizeOf = (value: unknown[] | Record<string, unknown>) =>
  Array.isArray(value) ? value.length : Object.keys(value).length

export function handoffTree(handoff: Record<string, unknown>): HandoffNode {
  return sizeOf(handoff) === 0 ? { kind: 'empty' } : containerNode(handoff, 0)
}

function nodeOf(value: unknown, depth: number): HandoffNode {
  if (Array.isArray(value) || isRecord(value)) {
    return sizeOf(value) === 0 ? { kind: 'empty' } : containerNode(value, depth)
  }
  if (typeof value === 'boolean') {
    return { kind: 'flag', value }
  }
  if (value === '') {
    return { kind: 'empty' }
  }
  if (typeof value === 'string' && isWebUrl(value)) {
    return { kind: 'link', url: value }
  }
  if (typeof value === 'string') {
    return value.includes('\n') || value.length > LONG_TEXT
      ? { kind: 'text', text: value }
      : { kind: 'value', text: value }
  }
  if (typeof value === 'number') {
    return { kind: 'value', text: String(value) }
  }
  return { kind: 'empty' }
}

function containerNode(value: unknown[] | Record<string, unknown>, depth: number): HandoffContainer {
  const base = { size: sizeOf(value), folded: depth > 1 }
  if (!Array.isArray(value)) {
    return {
      ...base,
      kind: 'fields',
      fields: Object.entries(value).map(([key, field]) => ({ key, node: nodeOf(field, depth + 1) })),
    }
  }
  if (value.every(isRecord)) {
    const columns = [...new Set(value.flatMap((row) => Object.keys(row)))]
    return {
      ...base,
      kind: 'table',
      columns,
      rows: value.map((row) => columns.map((column) => nodeOf(row[column], depth + 1))),
    }
  }
  return { ...base, kind: 'list', items: value.map((item) => nodeOf(item, depth + 1)) }
}
