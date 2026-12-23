import { StepId } from '@bernard/contracts/ids'
import { type DeliveryGraph, laneSteps, laneStepsOf } from '@bernard/contracts/pipeline/graph'
import {
  DONE,
  failureRoutes,
  isCommand,
  isGate,
  isInteractive,
  isParallel,
  type ParallelStep,
  passTarget,
} from '@bernard/contracts/step/step'
import { failureEdges, type PlainStep, type Route } from '#orchestrator/failure/edges.ts'
import { OUT_OF_SCOPE_WRITE } from '#orchestrator/session/write-scope.ts'
import { blockable, type RetryFrom, stepNode, type Transition } from '#orchestrator/step/node.ts'
import { commandOf, promptRecordOf } from '#orchestrator/step/request.ts'
import { gate } from './gates.ts'
import { interactiveNode } from './interactive-node.ts'
import type { NodeConfig } from './node.ts'
import { parallelNode } from './parallel-node.ts'

export interface GraphStatesOptions {
  graph: DeliveryGraph
  /** The id-path of the state the graph's steps are children of. */
  at: string
  /** The id-path of the `BLOCK` state a human block parks the steps in. */
  parkedAt: string
  route: Route
  retry?: RetryFrom
  /** The actions a merge at a gate runs. */
  onMerge?: string[]
  /** A step that reruns by itself on a failure of `rerunClass`, and runs the action `onPass` when it passes. */
  recording?: { step: StepId; rerunClass: string; onPass: string }
}

/** The steps of a graph that no parallel step runs as a lane: the states a graph machine declares. */
export function topSteps(graph: DeliveryGraph): StepId[] {
  const inLane = laneStepsOf(graph)
  return Object.keys(graph.steps)
    .map((key) => StepId.parse(key))
    .filter((name) => !inLane.has(name))
}

/** For each parallel step, the steps its lanes run: a retry of it refills their failures. */
export function parallelLeaves(graph: DeliveryGraph): Record<string, StepId[]> {
  return Object.fromEntries(
    Object.entries(graph.steps).flatMap(([name, step]) =>
      isParallel(step) ? [[name, step.parallel.flatMap((lane) => laneSteps(graph, lane))]] : [],
    ),
  )
}

/** One state per step of the graph that is not a lane, each built with the delivery's node builders. */
export function graphStates(options: GraphStatesOptions): Record<string, NodeConfig> {
  const { graph, at, parkedAt, route: topRoute, retry, onMerge, recording } = options
  const { steps, maxFailures } = graph

  const stepNodeOf = ({
    name,
    step,
    route,
    lane,
    laneOf,
    siblingSteps,
  }: {
    name: StepId
    step: PlainStep
    route: Route
    lane: StepId | undefined
    laneOf: StepId | undefined
    siblingSteps: StepId[]
  }): NodeConfig => {
    if (isGate(step)) {
      return gate({
        step: name,
        policy: step.policy,
        onPass: route.pass(step.onPass),
        changes: backTo(step.onChanges),
        onMerge,
      })
    }
    if (isInteractive(step)) {
      return interactiveNode({ step: name, onPass: route.pass(passTarget(name, step)) })
    }
    const recorded = recording?.step === name ? recording : undefined
    const refill = { type: 'refillFailures', params: { step: name } }
    return stepNode({
      step: name,
      work: workOf(step),
      parkedAt,
      ...(retry !== undefined && { retry }),
      ...(recorded !== undefined && { rerunClass: recorded.rerunClass }),
      ...(lane !== undefined && { lane }),
      ...(laneOf !== undefined && { laneOf }),
      siblingSteps,
      failureClasses: Object.keys(failureRoutes(name, step)).filter(
        (failureClass) => failureClass !== 'default' && failureClass !== OUT_OF_SCOPE_WRITE,
      ),
      onPass: {
        target: step.onPass === undefined ? route.pass(DONE) : route.pass(passTarget(name, step)),
        actions: recorded === undefined ? refill : [refill, recorded.onPass],
        description: 'passed',
      },
      onFail: failEdges({ name, step, route, lane, maxFailures }),
    })
  }

  return Object.fromEntries(
    topSteps(graph).map((name) => {
      const step = steps[name]
      if (step === undefined) {
        throw new Error(`"${name}" is not a step of the graph`)
      }
      if (isParallel(step)) {
        return [name, parallelNode({ graph, step: parallelOf(name, step), at, parkedAt, route: topRoute, stepNodeOf })]
      }
      return [
        name,
        blockable(name, {
          node: stepNodeOf({ name, step, route: topRoute, lane: undefined, laneOf: undefined, siblingSteps: [] }),
          parkedAt,
        }),
      ]
    }),
  )
}

const workOf = (step: Exclude<PlainStep, { gate: true } | { interactive: true }>) =>
  isCommand(step)
    ? commandOf(step)
    : {
        prompt: promptRecordOf(step.prompt),
        subagents: (step.subagents ?? []).map((subagent) => (typeof subagent === 'string' ? subagent : subagent.name)),
        handoff: step.handoff,
        model: step.model,
        effort: step.effort,
      }

function failEdges({
  name,
  step,
  route,
  lane,
  maxFailures,
}: {
  name: StepId
  step: Exclude<PlainStep, { gate: true } | { interactive: true }>
  route: Route
  lane: StepId | undefined
  maxFailures: number
}): Transition[] {
  if (step.onPass === undefined) {
    return [
      {
        target: route.fail(DONE),
        ...(lane !== undefined && { actions: { type: 'forwardLaneFailure', params: { step: name, lane } } }),
        description: 'failed',
      },
    ]
  }
  return failureEdges({
    name,
    step,
    route,
    maxFailures,
    guardFor: (failureClass) => [{ type: 'failedAs', params: { step: name, failureClass } }],
    forward: (to, exhausted) =>
      lane === undefined
        ? { type: 'forwardFailure', params: { step: name, to, ...(exhausted && { exhausted }) } }
        : { type: 'forwardLaneFailure', params: { step: name, lane, ...(exhausted && { exhausted }) } },
  })
}

const parallelOf = (name: StepId, step: ParallelStep) => ({ name, ...step })

const backTo = (onChanges: StepId | undefined) =>
  onChanges === undefined ? undefined : { to: onChanges, feedbackFor: onChanges }
