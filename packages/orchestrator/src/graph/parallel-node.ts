import { StepId } from '@bernard/contracts/ids'
import { type DeliveryGraph, laneSteps } from '@bernard/contracts/pipeline/graph'
import { DONE, isGate, isParallel, type ParallelStep, passTarget } from '@bernard/contracts/step/step'
import { and } from 'xstate'
import { failureEdges, type PlainStep, type Route } from '#orchestrator/failure/edges.ts'
import { ticketRequest } from '#orchestrator/step/request.ts'
import type { StepContext } from '#orchestrator/step/step.ts'
import type { NodeConfig } from './node.ts'

function plainStep(graph: Pick<DeliveryGraph, 'steps'>, name: string): PlainStep {
  const step = graph.steps[name]
  if (step === undefined || isParallel(step)) {
    throw new Error(`"${name}" is not a step a lane can run`)
  }
  return step
}

/**
 * A parallel step: one region per lane, each ending as `PASSED` or `FAILED` whatever its siblings do; once every
 * lane ended, the join passes when all passed, and routes the first failed lane's failure otherwise.
 */
export function parallelNode(options: {
  graph: DeliveryGraph
  step: ParallelStep & { name: StepId }
  /** The id-path of the graph's state. */
  at: string
  parkedAt: string
  route: Route
  stepNodeOf: (options: {
    name: StepId
    step: PlainStep
    route: Route
    lane: StepId | undefined
    laneOf: StepId | undefined
    siblingSteps: StepId[]
  }) => NodeConfig
}): NodeConfig {
  const { graph, step, at, parkedAt, route: joinRoute, stepNodeOf } = options
  const { name } = step
  const lanes = step.parallel.map((lane) => StepId.parse(lane))
  const leaves = lanes.flatMap((lane) => laneSteps(graph, lane))

  const region = (lane: StepId): NodeConfig => {
    const end = (result: 'PASSED' | 'FAILED') => `${at}.${name}.${lane}.${result}`
    const route: Route = {
      pass: (target) => (target === name || target === DONE ? end('PASSED') : target),
      fail: (target) => (target === name || target === DONE ? end('FAILED') : target),
      resume: () => name,
      blocked: parkedAt,
    }
    const inside = laneSteps(graph, lane)
    const siblingSteps = lanes.filter((other) => other !== lane).flatMap((other) => laneSteps(graph, other))
    const only = plainStep(graph, lane)
    const body: NodeConfig =
      inside.length === 1 && graph.origins?.[lane] === undefined
        ? withChanges(stepNodeOf({ name: lane, step: only, route, lane, laneOf: name, siblingSteps }), {
            lane,
            step: only,
            failed: end('FAILED'),
          })
        : {
            initial: lane,
            states: Object.fromEntries(
              inside.map((inner) => [
                inner,
                stepNodeOf({ name: inner, step: plainStep(graph, inner), route, lane, laneOf: name, siblingSteps }),
              ]),
            ),
          }
    const ended = (result: 'passed' | 'failed') => ({
      guard: { type: 'laneEnded', params: { step: lane, result } },
      target: result === 'passed' ? 'PASSED' : 'FAILED',
      description: `${result} before`,
    })
    return {
      initial: 'ENTER',
      states: {
        ENTER: {
          always: [
            ended('passed'),
            ended('failed'),
            { guard: { type: 'checkpointTaken', params: { step: name } }, target: lane },
          ],
        },
        [lane]: body,
        PASSED: { type: 'final', entry: { type: 'endLane', params: { step: lane, result: 'passed' } } },
        FAILED: { type: 'final', entry: { type: 'endLane', params: { step: lane, result: 'failed' } } },
      },
    }
  }

  return {
    type: 'parallel',
    meta: { kind: 'parallel', lanes },
    entry: [
      { type: 'enterLanes', params: { steps: leaves } },
      { type: 'forgetCheckpoint', params: { step: name } },
    ],
    invoke: {
      src: 'takeCheckpoint',
      input: ({ context }: { context: StepContext }) => ({
        request: ticketRequest(context, name),
        needed: leaves.some((leaf) => context.pipeline.scopes[leaf]?.write !== undefined),
      }),
      onDone: { actions: { type: 'holdCheckpoint', params: { step: name, lanes } } },
      onError: { target: parkedAt, actions: { type: 'parkLanes', params: { step: name, lanes } } },
    },
    on: { block: { target: parkedAt, actions: { type: 'parkLanes', params: { step: name, lanes } } } },
    states: Object.fromEntries(lanes.map((lane) => [lane, region(lane)])),
    onDone: [
      {
        guard: { type: 'lanesPassed', params: { lanes } },
        target: passTarget(name, step),
        actions: [{ type: 'refillFailures', params: { step: name } }, 'clearFailures'],
        description: 'passed',
      },
      ...failureEdges({
        name,
        step,
        route: joinRoute,
        maxFailures: graph.maxFailures,
        guardFor: (lane) => [{ type: 'firstFailedLane', params: { lanes, lane } }],
        forward: (_, exhausted) => ({ type: 'forwardFailures', params: { lanes, ...(exhausted && { exhausted }) } }),
        after: (target) => [{ type: 'handFeedback', params: { leaves, to: target } }],
      }).map(({ guards = [], ...rest }) => ({ ...rest, guard: and(guards) })),
    ],
  }
}

// A gate lane takes no `onChanges`: a change request fails the lane, with the feedback.
function withChanges(
  node: NodeConfig,
  { lane, step, failed }: { lane: StepId; step: PlainStep; failed: string },
): NodeConfig {
  if (!isGate(step) || step.policy !== 'block') {
    return node
  }
  const on = typeof node.on === 'object' && node.on !== null ? node.on : {}
  return {
    ...node,
    on: {
      ...on,
      'gate.changesRequested': {
        target: failed,
        actions: [
          { type: 'recordFeedback', params: { step: lane } },
          { type: 'failGate', params: { step: lane } },
        ],
      },
    },
  }
}
