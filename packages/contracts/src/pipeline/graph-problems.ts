import type { StepId } from '#contracts/ids.ts'
import type { Problem } from '#contracts/problem.ts'
import {
  BLOCK,
  type CallStep,
  DELIVER,
  type DeliveryStep,
  DONE,
  edgesOf,
  isCall,
  isGate,
  isParallel,
  type Target,
} from '#contracts/step/step.ts'
import { callParamProblems } from './call-params.ts'
import { type Ending, endingProblems, reportProblems, TICKET_ENDINGS } from './ending.ts'
import { parallelProblems, passProblems } from './lane-problems.ts'
import type { DeclaredGraph, DeclaredSteps } from './pipeline.ts'
import type { Segment, Segments } from './segment.ts'
import { CALL_SEPARATOR, expandSteps } from './segment-call.ts'

type Graph = { start: StepId; steps: Record<string, DeliveryStep> }

type Terminal = typeof DONE | typeof DELIVER

type Terminals = readonly Terminal[]

const isTerminal = (terminals: Terminals, target: string): target is Terminal =>
  terminals.some((terminal) => terminal === target)

function isAllowedEdge(
  {
    steps,
    exits,
    terminals,
  }: { steps: Record<string, DeliveryStep>; exits?: readonly string[] | undefined; terminals: Terminals },
  { field, target }: { field: string[]; target: Target },
): boolean {
  if (Object.hasOwn(steps, target) || exits?.includes(target) || (target === BLOCK && field[0] === 'onExhausted')) {
    return true
  }
  return exits === undefined && isTerminal(terminals, target) && (field[0] === 'onPass' || field[0] === 'onExhausted')
}

function refusedEdgeMessage(target: Target, exits: readonly string[] | undefined) {
  if (exits !== undefined && (target === DONE || target === DELIVER)) {
    return `a segment leaves by an exit, not by ${target}`
  }
  if (target === DELIVER) {
    return 'DELIVER leaves an upstream graph: a delivery graph ends at DONE'
  }
  return `"${target}" is not a step`
}

function edgeProblems(
  steps: Record<string, DeliveryStep>,
  { exits, terminals }: { exits?: readonly string[] | undefined; terminals: Terminals },
): Problem[] {
  const problems: Problem[] = []
  for (const [name, step] of Object.entries(steps)) {
    for (const edge of edgesOf(step)) {
      if (!isAllowedEdge({ steps, exits, terminals }, edge)) {
        problems.push({
          message: refusedEdgeMessage(edge.target, exits),
          path: ['steps', name, ...edge.field],
        })
      }
    }
  }
  return problems
}

function startProblems({ start, steps }: Graph, exits?: readonly string[]): Problem[] {
  const first = Object.hasOwn(steps, start) ? steps[start] : undefined
  if (first === undefined) {
    return [{ message: `"${start}" is not a step`, path: ['start'] }]
  }
  if (isGate(first)) {
    const owner = exits === undefined ? 'the graph' : 'the segment'
    return [{ message: `${owner} cannot start at a gate`, path: ['start'] }]
  }
  return []
}

function loopProblems(steps: Record<string, DeliveryStep>, terminals: Terminals): Problem[] {
  const problems: Problem[] = []
  const count = Object.keys(steps).length
  for (const name of Object.keys(steps)) {
    let at = steps[name]?.onPass
    for (let hops = 0; at !== undefined && at !== DONE && at !== DELIVER && at !== name && hops < count; hops++) {
      at = steps[at]?.onPass
    }
    if (at === name) {
      problems.push({
        message: `"${name}" never reaches ${terminals.join(' or ')}: its onPass edges loop`,
        path: ['steps', name],
      })
    }
  }
  return problems
}

function unreachableProblems({ start, steps }: Graph): Problem[] {
  const reached = new Set<string>([start])
  for (const name of reached) {
    const step = steps[name]
    if (step !== undefined) {
      const lanes = isParallel(step) ? step.parallel : []
      for (const target of [...edgesOf(step).map((edge) => edge.target), ...lanes]) {
        if (Object.hasOwn(steps, target)) {
          reached.add(target)
        }
      }
    }
  }
  return Object.keys(steps)
    .filter((n) => !reached.has(n))
    .map((name) => ({ message: `"${name}" is unreachable from start`, path: ['steps', name] }))
}

function graphProblems(
  graph: Graph,
  { exits, terminals }: { exits?: readonly string[]; terminals: Terminals },
): Problem[] {
  const shape = [
    ...edgeProblems(graph.steps, { exits, terminals }),
    ...startProblems(graph, exits),
    ...passProblems(graph.steps),
  ]
  if (shape.length > 0) {
    return shape
  }
  const loops = loopProblems(graph.steps, terminals)
  return loops.length > 0 ? loops : unreachableProblems(graph)
}

function segmentProblems(segment: Segment): Problem[] {
  const clashes = segment.exits
    .filter((exit) => Object.hasOwn(segment.steps, exit))
    .map((exit) => ({ message: `exit "${exit}" has the name of a step`, path: ['exits'] }))
  return clashes.length > 0 ? clashes : graphProblems(segment, { exits: segment.exits, terminals: [DONE] })
}

function exitEdgeProblems(
  { segment, exit }: { segment: Segment; exit: string },
  { target, path }: { target: string; path: string[] },
): Problem[] {
  const allowed = (field: string) => field === 'onExhausted' || (target !== BLOCK && field === 'onPass')
  const problems: Problem[] = []
  for (const [inner, step] of Object.entries(segment.steps)) {
    for (const { field, target: edge } of edgesOf(step)) {
      if (edge === exit && !allowed(field[0] ?? '')) {
        problems.push({
          message: `"${target}" cannot be the target of ${field.join('.')} of "${inner}": it leaves by exit "${exit}"`,
          path,
        })
      }
    }
  }
  return problems
}

function wiredExitProblems(
  { segment, graph, terminals }: { segment: Segment; graph: DeclaredSteps; terminals: Terminals },
  { call, at }: { call: CallStep; at: (...path: string[]) => string[] },
): Problem[] {
  const problems: Problem[] = []
  for (const [exit, target] of Object.entries(call.exits)) {
    if (!segment.exits.includes(exit)) {
      problems.push({ message: `"${exit}" is not an exit of segment "${call.segment}"`, path: at('exits') })
    } else if (!isTerminal(terminals, target) && target !== BLOCK && !Object.hasOwn(graph.steps, target)) {
      problems.push({ message: `"${target}" is not a step`, path: at('exits', exit) })
    } else if (isTerminal(terminals, target) || target === BLOCK) {
      problems.push(...exitEdgeProblems({ segment, exit }, { target, path: at('exits', exit) }))
    }
  }
  return problems
}

function callProblems(
  { segments, graph, terminals }: { segments: Record<string, Segment>; graph: DeclaredSteps; terminals: Terminals },
  { callName, call }: { callName: string; call: CallStep },
): Problem[] {
  const at = (...path: string[]) => ['steps', callName, ...path]
  const segment = Object.hasOwn(segments, call.segment) ? segments[call.segment] : undefined
  if (segment === undefined) {
    return [{ message: `"${call.segment}" is not a segment`, path: at('segment') }]
  }

  const unwired = segment.exits
    .filter((e) => !Object.hasOwn(call.exits, e))
    .map((exit) => ({ message: `exit "${exit}" of segment "${call.segment}" is not wired`, path: at('exits') }))
  const params = callParamProblems(segment, call.params).map((message) => ({
    message,
    path: at('params'),
  }))
  return [...unwired, ...wiredExitProblems({ segment, graph, terminals }, { call, at }), ...params]
}

export function segmentsProblems(segments: Record<string, Segment>): Problem[] {
  return Object.entries(segments).flatMap(([name, segment]) =>
    segmentProblems(segment).map((problem) => ({ ...problem, path: ['segments', name, ...problem.path] })),
  )
}

export function declaredGraphProblems({
  segments,
  graph,
  terminals,
  endings,
  reportsOnPass = false,
}: {
  segments: Segments
  graph: DeclaredSteps
  terminals: Terminals
  endings: readonly Ending[]
  reportsOnPass?: boolean
}): Problem[] {
  const calls = [
    ...Object.entries(graph.steps).flatMap(([stepName, step]) =>
      isCall(step) ? callProblems({ segments, graph, terminals }, { callName: stepName, call: step }) : [],
    ),
    ...parallelProblems(graph),
  ]
  if (calls.length > 0) {
    return calls
  }
  // The expanded steps are the plain graph's checks run over each call's copy: report them at the call.
  const expanded = expandSteps(segments, graph)
  const shape = graphProblems(expanded, { terminals })
  const problems =
    shape.length === 0 && terminals.includes(DONE)
      ? [...endingProblems(expanded, { allowed: endings }), ...(reportsOnPass ? reportProblems(expanded) : [])]
      : shape
  return problems.map((problem) => {
    const [steps, stepName, ...field] = problem.path
    const call = stepName?.split(CALL_SEPARATOR)[0]
    return steps === 'steps' && call !== undefined && call !== stepName
      ? { ...problem, path: ['steps', call, ...field] }
      : problem
  })
}

export function graphsProblems({
  segments,
  graphs,
}: {
  segments: Record<string, Segment>
  graphs: Record<string, DeclaredGraph>
}): Problem[] {
  return Object.entries(graphs).flatMap(([name, graph]) =>
    declaredGraphProblems({ segments, graph, terminals: [DONE], endings: TICKET_ENDINGS, reportsOnPass: true }).map(
      (problem) => ({
        ...problem,
        path: ['graphs', name, ...problem.path],
      }),
    ),
  )
}
