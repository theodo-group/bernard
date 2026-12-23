import { StepId } from '@bernard/contracts/ids'
import {
  BLOCK,
  type DeliveryStep,
  DONE,
  failureRoutes,
  type Next,
  type ParallelStep,
} from '@bernard/contracts/step/step'
import type { Transition } from '#orchestrator/step/node.ts'

export type PlainStep = Exclude<DeliveryStep, { parallel: string[] }>

/** Where a step's edges lead: a lane's leave through the end of the lane, its own steps' stay where they are. */
export interface Route {
  pass: (target: Next) => string
  fail: (target: Next) => string
  /** The step a retry from `BLOCK` runs again once a failure was sent to `target`. */
  resume: (target: StepId) => StepId
  blocked: string
}

/**
 * The edges a failed step leaves through: one per route of its `onFail` while it has failures left, then its
 * `onExhausted`. `guardFor` tells a route key's failure apart, `forward` hands the failure to the step it goes to.
 */
export function failureEdges({
  name,
  step,
  route,
  maxFailures,
  guardFor,
  forward,
  after = () => [],
}: {
  name: StepId
  step: Exclude<PlainStep, { gate: true }> | ParallelStep
  route: Route
  maxFailures: number
  guardFor: (routeKey: string) => NonNullable<Transition['guards']>
  forward: (to: StepId, exhausted?: true) => unknown
  after?: (target: StepId) => unknown[]
}): Transition[] {
  const { default: fallback = name, ...byClass } = failureRoutes(name, step)
  const routes = [
    ...Object.entries(byClass).map(([routeKey, target]) => ({ routeKey, target })),
    { routeKey: undefined, target: fallback },
  ]
  const guardsFor = (routeKey: string | undefined) => (routeKey === undefined ? [] : guardFor(routeKey))
  const budget = { type: 'failuresLeft', params: { step: name, max: step.maxFailures ?? maxFailures } }
  const retries = routes.map(({ routeKey, target }) => ({
    guards: [...guardsFor(routeKey), budget],
    target: route.fail(target),
    reenter: true,
    actions: [{ type: 'countFailure', params: { step: name } }, forward(target), ...after(target)],
    description: routeKey ?? 'failed',
  }))
  if (step.onExhausted !== BLOCK) {
    const target = step.onExhausted
    return [
      ...retries,
      {
        target: route.fail(target),
        actions: [
          { type: 'recordExhausted', params: { step: name } },
          { type: 'refillFailures', params: { step: name } },
          ...(target === DONE ? [] : [forward(name, true), ...after(StepId.parse(target))]),
        ],
        description: 'no failures left',
      },
    ]
  }
  return [
    ...retries,
    ...routes.map(({ routeKey, target }) => ({
      guards: guardsFor(routeKey),
      target: route.blocked,
      actions: [
        { type: 'recordExhausted', params: { step: name } },
        forward(route.resume(target)),
        { type: 'resumeAt', params: { step: route.resume(target) } },
      ],
      description: routeKey === undefined ? 'no failures left' : `${routeKey}, no failures left`,
    })),
  ]
}
