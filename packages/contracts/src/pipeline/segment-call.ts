import { StepId } from '#contracts/ids.ts'
import {
  BLOCK,
  type CallStep,
  DELIVER,
  type DeliveryStep,
  DONE,
  handoffOf,
  isCall,
  isCommand,
  isGate,
  isParallel,
  type Next,
  type SegmentAgentStep,
  type Target,
} from '#contracts/step/step.ts'
import { promptOfCall } from './call-params.ts'
import type { DeliveryGraph } from './graph.ts'
import type { DeclaredSteps, Pipeline } from './pipeline.ts'
import type { Segments } from './segment.ts'

const isTerminal = (target: Target): target is typeof DONE | typeof BLOCK | typeof DELIVER =>
  target === DONE || target === BLOCK || target === DELIVER

// `KebabCase` forbids it in a step's name, so an expanded name never clashes with a declared one.
export const CALL_SEPARATOR = '--'

export function expandGraph(delivery: Pick<Pipeline['delivery'], 'segments' | 'graphs'>, name: string): DeliveryGraph {
  const graph = delivery.graphs[name]
  if (graph === undefined) {
    throw new Error(`"${name}" is not a declared graph`)
  }
  return expandSteps(delivery.segments, graph)
}

export function expandSteps(segments: Segments, graph: DeclaredSteps): DeliveryGraph {
  const entry = (target: StepId): StepId => {
    const step = Object.hasOwn(graph.steps, target) ? graph.steps[target] : undefined
    return step !== undefined && isCall(step)
      ? StepId.parse(`${target}${CALL_SEPARATOR}${segments[step.segment]?.start}`)
      : target
  }
  const toGraph = (target: Target): Target => (isTerminal(target) ? target : entry(target))

  const steps: Record<string, DeliveryStep> = {}
  const origins: Record<string, { call: string; segment: string }> = {}
  for (const [stepName, step] of Object.entries(graph.steps)) {
    if (!isCall(step)) {
      steps[stepName] = retarget(step, toGraph)
      continue
    }
    const segment = segments[step.segment]
    if (segment === undefined) {
      throw new Error(`"${step.segment}" is not a segment`)
    }
    const inside = (target: Target): Target => {
      if (Object.hasOwn(segment.steps, target)) {
        return StepId.parse(`${stepName}${CALL_SEPARATOR}${target}`)
      }
      return toGraph(Object.hasOwn(step.exits, target) ? (step.exits[target] ?? target) : target)
    }
    for (const [inner, innerStep] of Object.entries(segment.steps)) {
      const plain =
        isGate(innerStep) || isCommand(innerStep) ? innerStep : calledStep(step, { name: inner, step: innerStep })
      const expandedName = StepId.parse(`${stepName}${CALL_SEPARATOR}${inner}`)
      steps[expandedName] = retarget(plain, inside)
      origins[expandedName] = { call: stepName, segment: step.segment }
    }
  }
  return { description: graph.description, start: entry(graph.start), steps, maxFailures: graph.maxFailures, origins }
}

function calledStep({ params }: CallStep, { name, step }: { name: string; step: SegmentAgentStep }): DeliveryStep {
  const { takes: _takes, ...rest } = step
  return { ...rest, prompt: promptOfCall(step, params), handoff: handoffOf(name, step) }
}

function retarget(step: DeliveryStep, to: (target: Target) => Target): DeliveryStep {
  // Warning: a target moved to one of the wrong kind stays as it was. The refinements expand a graph that failed
  // its parse, whose edges they report; a valid graph's calls never move an edge to the wrong kind (`callProblems`).
  const next = (target: Next): Next => {
    const moved = to(target)
    return moved === BLOCK ? target : moved
  }
  const toStep = (target: StepId): StepId => {
    const moved = to(target)
    return isTerminal(moved) ? target : moved
  }
  if (isGate(step)) {
    return {
      ...step,
      onPass: next(step.onPass),
      ...(step.onChanges === undefined ? {} : { onChanges: toStep(step.onChanges) }),
    }
  }
  const onPass = step.onPass === undefined ? {} : { onPass: next(step.onPass) }
  const laneKeys = new Map<string, string>(isParallel(step) ? step.parallel.map((lane) => [lane, toStep(lane)]) : [])
  const onFail =
    step.onFail === undefined
      ? {}
      : {
          onFail:
            typeof step.onFail === 'string'
              ? toStep(step.onFail)
              : Object.fromEntries(
                  Object.entries(step.onFail).map(([key, target]) => [laneKeys.get(key) ?? key, toStep(target)]),
                ),
        }
  const lanes = isParallel(step) ? { parallel: step.parallel.map(toStep) } : {}
  return { ...step, ...onPass, ...lanes, ...onFail, onExhausted: to(step.onExhausted) }
}
