import type { Problem } from '#contracts/problem.ts'
import {
  DELIVER,
  DONE,
  isCall,
  isGate,
  isInteractive,
  isParallel,
  routesOf,
  TICKETS_STEP,
} from '#contracts/step/step.ts'
import { ENDINGS, REPORT } from './ending.ts'
import { declaredGraphProblems } from './graph-problems.ts'
import type { DeclaredSteps } from './pipeline.ts'
import type { Segments } from './segment.ts'
import { CALL_SEPARATOR, expandSteps } from './segment-call.ts'

const UPSTREAM = 'upstream'

const DOWNSTREAM = 'downstream'

const at = (...path: string[]) => [UPSTREAM, 'steps', ...path]

function ticketsStepProblems(upstream: DeclaredSteps): Problem[] {
  const step = Object.hasOwn(upstream.steps, TICKETS_STEP) ? upstream.steps[TICKETS_STEP] : undefined
  const field = (...path: string[]) => at(TICKETS_STEP, ...path)
  if (step === undefined) {
    return []
  }
  if (isGate(step)) {
    return [
      { message: 'the "tickets" step cannot be a gate: it runs a skill, a command or a script', path: field('gate') },
    ]
  }
  if (isInteractive(step)) {
    return [
      {
        message: 'the "tickets" step cannot be interactive: the plan was approved before it',
        path: field('interactive'),
      },
    ]
  }
  if (isCall(step)) {
    return [
      {
        message: 'the "tickets" step cannot call a segment: the delivery starts from its output',
        path: field('segment'),
      },
    ]
  }
  if (isParallel(step)) {
    return [
      {
        message: 'the "tickets" step cannot be a parallel step: it writes the tickets itself',
        path: field('parallel'),
      },
    ]
  }
  const problems: Problem[] = []
  if (step.onPass !== DELIVER) {
    problems.push({
      message: 'the "tickets" step must go to DELIVER on pass: the delivery starts from its output',
      path: field('onPass'),
    })
  }
  if ('handoff' in step && step.handoff !== undefined && step.handoff !== 'tickets') {
    problems.push({
      message: 'the "tickets" step hands off "tickets": the run reads the tickets from that handoff',
      path: field('handoff'),
    })
  }
  return problems
}

function ticketsLaneProblems(upstream: DeclaredSteps): Problem[] {
  return Object.entries(upstream.steps).flatMap(([name, step]) =>
    (isParallel(step) ? step.parallel : []).flatMap((lane, index) =>
      lane === TICKETS_STEP
        ? [
            {
              message: 'the "tickets" step cannot be a lane: it is a step of the upstream graph itself',
              path: at(name, 'parallel', String(index)),
            },
          ]
        : [],
    ),
  )
}

function interactiveLaneProblems(upstream: DeclaredSteps): Problem[] {
  return Object.entries(upstream.steps).flatMap(([name, step]) =>
    (isParallel(step) ? step.parallel : []).flatMap((lane, index) => {
      const found = Object.hasOwn(upstream.steps, lane) ? upstream.steps[lane] : undefined
      return found !== undefined && isInteractive(found)
        ? [
            {
              message: `"${lane}" cannot be a lane: an interactive step waits for the human, so it takes its own onPass`,
              path: at(name, 'parallel', String(index)),
            },
          ]
        : []
    }),
  )
}

function deliverProblems(upstream: DeclaredSteps): Problem[] {
  return Object.entries(upstream.steps).flatMap(([name, step]) =>
    routesOf(step)
      .filter(({ field, target }) => target === DELIVER && !(name === TICKETS_STEP && field.join('.') === 'onPass'))
      .map(({ field }) => ({
        message: `only the "${TICKETS_STEP}" step reaches DELIVER, by its onPass`,
        path: at(name, ...field),
      })),
  )
}

function endProblems(upstream: DeclaredSteps): Problem[] {
  const ends = Object.values(upstream.steps).some((step) => routesOf(step).some(({ target }) => target === DONE))
  return ends
    ? []
    : [{ message: `an upstream with no "${TICKETS_STEP}" step must end the feature: a step reaches DONE`, path: at() }]
}

export function ticketsProblems(upstream: DeclaredSteps, delivers: boolean): Problem[] {
  return [
    ...(delivers ? ticketsStepProblems(upstream) : endProblems(upstream)),
    ...ticketsLaneProblems(upstream),
    ...interactiveLaneProblems(upstream),
    ...deliverProblems(upstream),
  ]
}

export function upstreamGraphProblems(upstream: DeclaredSteps, segments: Segments): Problem[] {
  return declaredGraphProblems({ segments, graph: upstream, terminals: [DELIVER, DONE], endings: ENDINGS }).map(
    (problem) => ({
      ...problem,
      path: [UPSTREAM, ...problem.path],
    }),
  )
}

export function downstreamGraphProblems(downstream: DeclaredSteps, segments: Segments): Problem[] {
  return declaredGraphProblems({ segments, graph: downstream, terminals: [DONE], endings: ENDINGS }).map((problem) => ({
    ...problem,
    path: [DOWNSTREAM, ...problem.path],
  }))
}

export function stepNamespaceProblems({
  upstream,
  downstream,
  delivery,
}: {
  upstream: DeclaredSteps
  downstream: DeclaredSteps
  delivery: { segments: Segments; graphs: Record<string, DeclaredSteps> }
}): Problem[] {
  const upstreamSteps = Object.keys(expandSteps(delivery.segments, upstream).steps)
  const downstreamSteps = Object.keys(expandSteps(delivery.segments, downstream).steps)
  const shared = downstreamSteps
    .filter((name) => upstreamSteps.includes(name))
    .map((name) => ({
      message: `"${name}" is a step of upstream and of downstream: both run in the feature, step ids are one namespace`,
      path: [DOWNSTREAM, 'steps', callOf(name)],
    }))
  return [
    ...shared,
    ...clashesWithDelivery(delivery, {
      steps: upstreamSteps,
      graph: UPSTREAM,
      pathOf: (name) => at(callOf(name)),
    }),
    ...clashesWithDelivery(delivery, {
      steps: downstreamSteps,
      graph: DOWNSTREAM,
      pathOf: (name, graphName) => ['delivery', 'graphs', graphName, 'steps', callOf(name)],
    }),
  ]
}

const callOf = (name: string) => name.split(CALL_SEPARATOR)[0] ?? name

const REPORT_HINT = `: when both end on "${REPORT}", one calls a segment whose step is named "${REPORT}"`

function clashesWithDelivery(
  delivery: { segments: Segments; graphs: Record<string, DeclaredSteps> },
  {
    steps,
    graph,
    pathOf,
  }: {
    steps: string[]
    graph: typeof UPSTREAM | typeof DOWNSTREAM
    pathOf: (name: string, graphName: string) => string[]
  },
): Problem[] {
  return Object.entries(delivery.graphs).flatMap(([graphName, delivered]) => {
    const names = new Set(Object.keys(expandSteps(delivery.segments, delivered).steps))
    return steps
      .filter((name) => names.has(name))
      .map((name) => ({
        message: `"${name}" is a step of ${graph} and of the delivery graph "${graphName}": step ids are one namespace${
          name.split(CALL_SEPARATOR).at(-1) === REPORT ? REPORT_HINT : ''
        }`,
        path: pathOf(name, graphName),
      }))
  })
}
