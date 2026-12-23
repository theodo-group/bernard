import { type DeliveryGraph, laneStepsOf } from '@bernard/contracts/pipeline/graph'
import { BLOCK, DONE } from '@bernard/contracts/step/step'
import type { Route } from './failure/edges.ts'
import { routersTo } from './failure/routers.ts'
import { graphStates, parallelLeaves, topSteps } from './graph-states.ts'
import type { NodeConfig } from './node.ts'
import { retrySteps } from './retry-steps.ts'
import { parkedNode, type RetryFrom } from './step/node.ts'

export function graphNode(graph: DeliveryGraph, { at }: { at: string }): NodeConfig {
  const retry: RetryFrom = {
    at,
    retrySteps: retrySteps(graph, laneStepsOf(graph)),
    routersOf: (target) => routersTo(graph, target),
  }

  const route: Route = {
    pass: (target) => target,
    fail: (target) => target,
    resume: (target) => target,
    blocked: BLOCK,
  }

  return {
    initial: graph.start,
    states: {
      ...graphStates({ graph, at, parkedAt: `${at}.${BLOCK}`, route, retry, onMerge: ['recordMerge'] }),
      [BLOCK]: parkedNode(topSteps(graph), {
        before: [{ type: 'refillFailures', params: {} }],
        retry,
        parallels: parallelLeaves(graph),
      }),
      [DONE]: { type: 'final' },
    },
    onDone: { target: DONE },
  }
}
