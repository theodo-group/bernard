/* The subset of XState's StateNode this renderer reads. */
interface Node {
  id: string
  key: string
  type: 'atomic' | 'compound' | 'parallel' | 'final' | 'history'
  meta?: { kind?: string | undefined; command?: boolean | undefined } | undefined
  states: Record<string, Node>
  initial?: { target: readonly Node[] } | undefined
  transitions: Map<string, readonly Edge[]>
  always?: readonly Edge[] | undefined
}
interface Edge {
  eventType: string
  target?: readonly Node[] | undefined
  guard?: unknown
  description?: string | undefined
}

/** Events a human sends: a state that listens for one waits on a human. */
const HUMAN_EVENTS = [
  'gate.approved',
  'gate.changesRequested',
  'pr.merged',
  'step.completed',
  'decisions.answered',
  'decisions.confirmed',
  'retry',
  'fresh',
  'allow',
]

export interface MermaidOptions {
  /** Draw a step as a single box (default), or show its running / failed / awaitingAnswers states. */
  expandSteps?: boolean
}

/** Renders a machine, or one of its state nodes, as a Mermaid state diagram. */
export function toMermaid(machineOrNode: { root: Node } | Node, options: MermaidOptions = {}): string {
  const root = 'root' in machineOrNode ? machineOrNode.root : machineOrNode
  const lines = ['stateDiagram-v2']
  const human: string[] = []
  const expanded = (node: Node) =>
    node.type === 'parallel' || (node.type === 'compound' && (options.expandSteps || node.meta?.kind !== 'step'))

  const draw = (parent: Node, indent: string) => {
    if (parent.type === 'parallel') {
      Object.values(parent.states).forEach((region, index) => {
        if (index > 0) {
          lines.push(`${indent}--`)
        }
        draw(region, indent)
      })
      return
    }
    const initial = parent.initial?.target[0]
    if (initial) {
      lines.push(`${indent}[*] --> ${id(initial)}`)
    }
    for (const node of Object.values(parent.states)) {
      if (expanded(node)) {
        lines.push(`${indent}state "${name(node)}" as ${id(node)} {`)
        draw(node, `${indent}  `)
        lines.push(`${indent}}`)
      } else {
        lines.push(`${indent}state "${name(node)}" as ${id(node)}`)
      }
      lines.push(...finalEdge(node, indent))
      if (listensForHuman(node)) {
        human.push(id(node))
      }
    }
    // Edges are drawn in the scope of their source, where both ends are declared.
    for (const node of Object.values(parent.states)) {
      lines.push(...edgeLines(node, indent))
    }
  }

  draw(root, '  ')
  if (human.length > 0) {
    lines.push('  classDef human fill:#fde68a,stroke:#b45309,color:#1f2937')
    lines.push(`  class ${human.join(',')} human`)
  }
  return `${lines.join('\n')}\n`
}

function finalEdge(node: Node, indent: string): string[] {
  return node.type === 'final' ? [`${indent}${id(node)} --> [*]`] : []
}

function edgeLines(node: Node, indent: string): string[] {
  return edgesOf(node).flatMap((edge) =>
    (edge.target ?? []).map((target) => `${indent}${id(node)} --> ${id(target)} : ${label(edge)}`),
  )
}

function edgesOf(node: Node): Edge[] {
  const shown = [...node.transitions].filter(([event]) => event !== 'block').flatMap(([, edges]) => edges)
  return [...shown, ...(node.always ?? [])]
}

function listensForHuman(node: Node): boolean {
  return [...node.transitions.keys()].some((event) => HUMAN_EVENTS.includes(event))
}

function name(node: Node): string {
  return node.meta?.command === true ? `${node.key} (command)` : node.key
}

function id(node: Node): string {
  return node.id.replace(/[^A-Za-z0-9]/g, '_')
}

function label(edge: Edge): string {
  if (edge.description) {
    return edge.description
  }
  const event = edge.eventType.startsWith('xstate.done.')
    ? 'done'
    : edge.eventType.startsWith('xstate.error.')
      ? 'error'
      : edge.eventType || 'always'
  const guard = guardLabel(edge.guard)
  return guard ? `${event} [${guard}]` : event
}

function guardLabel(guard: unknown): string | undefined {
  if (guard === undefined) {
    return undefined
  }
  if (typeof guard === 'string') {
    return guard
  }
  if (typeof guard === 'object' && guard !== null && 'type' in guard) {
    return String(guard.type)
  }
  if (typeof guard === 'function') {
    if ('guards' in guard && Array.isArray(guard.guards)) {
      return guard.guards.map(guardLabel).join(' and ')
    }
    return guard.name || 'guard'
  }
  return 'guard'
}
