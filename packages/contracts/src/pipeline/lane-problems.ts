import { globsOverlap } from '#contracts/globs/glob-overlap.ts'
import type { Problem } from '#contracts/problem.ts'
import {
  BLOCK,
  DELIVER,
  type DeliveryStep,
  DONE,
  type GraphStep,
  isCall,
  isGate,
  isParallel,
  type ParallelStep,
  routesOf,
  type UpstreamStep,
} from '#contracts/step/step.ts'
import { type DeliveryGraph, laneSteps, lanesOf } from './graph.ts'
import type { DeclaredSteps, Pipeline } from './pipeline.ts'
import { expandGraph, expandSteps } from './segment-call.ts'

type Scopes = Pipeline['scopes']

type Lane = { lane: string; globs: string[] }

function overlapProblems(lanes: Lane[], path: string[]): Problem[] {
  const problems: Problem[] = []
  for (const [index, first] of lanes.entries()) {
    for (const second of lanes.slice(index + 1)) {
      const clash = first.globs
        .flatMap((one) => second.globs.map((other) => [one, other] as const))
        .find(([one, other]) => globsOverlap(one, other))
      if (clash !== undefined) {
        problems.push({
          message: `the write scopes of the lanes "${first.lane}" and "${second.lane}" overlap: "${clash[0]}" and "${clash[1]}"`,
          path,
        })
      }
    }
  }
  return problems
}

function parallelScopeProblems({ graph, scopes }: { graph: DeliveryGraph; scopes: Scopes }, path: string[]): Problem[] {
  const problems: Problem[] = []
  for (const [stepName, step] of Object.entries(graph.steps).filter((entry): entry is [string, ParallelStep] =>
    isParallel(entry[1]),
  )) {
    const lanes = step.parallel.map((lane) => ({
      lane,
      globs: laneSteps(graph, lane).flatMap((laneStep) => scopes[laneStep]?.write ?? []),
    }))
    problems.push(...overlapProblems(lanes, [...path, 'steps', stepName, 'parallel']))
  }
  return problems
}

export function laneScopeProblems({
  delivery,
  upstream,
  downstream,
  scopes,
}: {
  delivery: Pick<Pipeline['delivery'], 'segments' | 'graphs'>
  upstream: DeclaredSteps
  downstream: DeclaredSteps
  scopes: Scopes
}): Problem[] {
  return [
    ...parallelScopeProblems({ graph: expandSteps(delivery.segments, upstream), scopes }, ['upstream']),
    ...parallelScopeProblems({ graph: expandSteps(delivery.segments, downstream), scopes }, ['downstream']),
    ...Object.keys(delivery.graphs).flatMap((name) =>
      parallelScopeProblems({ graph: expandGraph(delivery, name), scopes }, ['delivery', 'graphs', name]),
    ),
  ]
}

export function passProblems(steps: Record<string, DeliveryStep>): Problem[] {
  const lanes = new Set(Object.values(lanesOf({ steps })).flat())
  return Object.entries(steps)
    .filter(([name, step]) => step.onPass === undefined && !lanes.has(name))
    .map(([name]) => ({
      message: `"${name}" needs an onPass: only a lane takes none`,
      path: ['steps', name, 'onPass'],
    }))
}

function gatePassProblems({ lane, owner }: { lane: string; owner: string }, onPass: string): Problem[] {
  return onPass === owner || onPass === DONE || onPass === DELIVER
    ? []
    : [
        {
          message: `"${lane}" is a lane: its onPass leads only to "${owner}", not to "${onPass}"`,
          path: ['steps', lane, 'onPass'],
        },
      ]
}

function routeFieldProblems(
  { lane, owner }: { lane: string; owner: string },
  step: GraphStep | UpstreamStep,
): Problem[] {
  const fields: string[] = []
  if (isGate(step)) {
    if (step.onChanges !== undefined) {
      fields.push('onChanges')
    }
  } else if (!isCall(step) && !isParallel(step)) {
    if (step.onPass !== undefined) {
      fields.push('onPass')
    }
    if (step.onFail !== undefined) {
      fields.push('onFail')
    }
    if (step.onExhausted !== BLOCK) {
      fields.push('onExhausted')
    }
    if (step.maxFailures !== undefined) {
      fields.push('maxFailures')
    }
  }
  const refused = fields.map((field) => ({
    message: `"${lane}" is a lane: it takes no ${field}, its parallel step routes`,
    path: ['steps', lane, field],
  }))
  return isGate(step) ? [...gatePassProblems({ lane, owner }, step.onPass), ...refused] : refused
}

function laneShapeProblems(
  { graph, owner }: { graph: DeclaredSteps; owner: { name: string; step: ParallelStep } },
  { lane, index }: { lane: string; index: number },
): Problem[] {
  const at = ['steps', owner.name, 'parallel', String(index)]
  if (lane === owner.name) {
    return [{ message: `"${lane}" cannot be a lane of itself`, path: at }]
  }
  const step = Object.hasOwn(graph.steps, lane) ? graph.steps[lane] : undefined
  if (step === undefined) {
    return [{ message: `"${lane}" is not a step`, path: at }]
  }
  if (isParallel(step)) {
    return [{ message: `"${lane}" is a parallel step: a lane cannot be one`, path: at }]
  }
  if (isCall(step)) {
    return Object.entries(step.exits)
      .filter(([, target]) => target !== owner.name && target !== BLOCK)
      .map(([exit, target]) => ({
        message: `"${lane}" is a lane: its exit "${exit}" leads to "${target}", a lane leaves only by "${owner.name}"`,
        path: ['steps', lane, 'exits', exit],
      }))
  }
  return routeFieldProblems({ lane, owner: owner.name }, step)
}

function routedLaneProblems(graph: DeclaredSteps, owners: Map<string, string>): Problem[] {
  const problems: Problem[] = []
  for (const [name, step] of Object.entries(graph.steps)) {
    if (owners.has(name)) {
      continue
    }
    for (const { field, target } of routesOf(step)) {
      if (owners.has(target)) {
        problems.push({
          message: `"${target}" is a lane: nothing routes to it, ${field.join('.')} of "${name}" does`,
          path: ['steps', name, ...field],
        })
      }
    }
  }
  if (owners.has(graph.start)) {
    problems.push({ message: `"${graph.start}" is a lane: the graph cannot start at it`, path: ['start'] })
  }
  return problems
}

function ownershipProblems(graph: DeclaredSteps, parallels: [string, ParallelStep][]): Problem[] {
  const owners = new Map<string, string>()
  const problems: Problem[] = []
  for (const [name, step] of parallels) {
    for (const [index, lane] of step.parallel.entries()) {
      const first = owners.get(lane)
      if (first === undefined) {
        owners.set(lane, name)
      } else {
        problems.push({
          message: `"${lane}" is a lane of "${first}" and "${name}": a lane has one parallel step`,
          path: ['steps', name, 'parallel', String(index)],
        })
      }
    }
  }
  return [...problems, ...routedLaneProblems(graph, owners)]
}

export function parallelProblems(graph: DeclaredSteps): Problem[] {
  const parallels = Object.entries(graph.steps).filter((entry): entry is [string, ParallelStep] => isParallel(entry[1]))
  const problems: Problem[] = []
  for (const [name, step] of parallels) {
    for (const [index, lane] of step.parallel.entries()) {
      problems.push(...laneShapeProblems({ graph, owner: { name, step } }, { lane, index }))
    }
    if (typeof step.onFail === 'object') {
      for (const key of Object.keys(step.onFail).filter(
        (k) => k !== 'default' && !step.parallel.some((lane) => lane === k),
      )) {
        problems.push({ message: `"${key}" is not a lane of "${name}"`, path: ['steps', name, 'onFail', key] })
      }
    }
  }
  return [...problems, ...ownershipProblems(graph, parallels)]
}
