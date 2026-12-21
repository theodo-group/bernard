import type { DeliveryGraph } from './graph.ts'
import type { Problem } from './problem.ts'
import { type DeliveryStep, DONE, edgesOf, isCommand, isGate, isParallel } from './step.ts'

export const MERGE = 'merge'
export const READY_FOR_REVIEW = 'ready-for-review'
const REPORT = 'report'

export const ENDINGS = [MERGE, READY_FOR_REVIEW, REPORT] as const

export type Ending = (typeof ENDINGS)[number]

type Ended = Pick<DeliveryGraph, 'steps' | 'origins'>

function endingOfStep(graph: Ended, { name, step }: { name: string; step: DeliveryStep }): Ending | undefined {
  const segment = graph.origins?.[name]?.segment
  if (segment === MERGE || segment === READY_FOR_REVIEW) {
    return segment
  }
  if (isGate(step) || isCommand(step) || isParallel(step)) {
    return undefined
  }
  return (step.skill ?? name) === REPORT ? REPORT : undefined
}

function closers(graph: Ended): { label: string; name: string; step: DeliveryStep; path: string[] }[] {
  return Object.entries(graph.steps).flatMap(([name, step]) => {
    const edge = edgesOf(step).find(({ target }) => target === DONE)
    if (edge === undefined) {
      return []
    }
    const call = graph.origins?.[name]?.call
    return [
      {
        label: call ?? name,
        name,
        step,
        path: call === undefined ? ['steps', name, ...edge.field] : ['steps', call, 'exits'],
      },
    ]
  })
}

export function endingOf(graph: Ended): Ending {
  const [first] = closers(graph)
  const ending = first === undefined ? undefined : endingOfStep(graph, first)
  if (ending === undefined) {
    throw new Error('the graph has no ending: DONE follows nothing')
  }
  return ending
}

export const landsCode = (graph: Ended): boolean => endingOf(graph) === MERGE

const FOLLOWS = `DONE follows a call to the segment "${MERGE}" or "${READY_FOR_REVIEW}", or a step that runs the skill "${REPORT}"`

export function endingProblems(graph: Ended): Problem[] {
  const problems: Problem[] = []
  const seen = new Set<string>()
  let first: { label: string; ending: Ending } | undefined
  for (const { label, name, step, path } of closers(graph)) {
    if (seen.has(label)) {
      continue
    }
    seen.add(label)
    const ending = endingOfStep(graph, { name, step })
    if (ending === undefined) {
      const what = isGate(step) ? 'is a gate before DONE' : 'leads to DONE but is not an ending'
      problems.push({ message: `"${label}" ${what}: ${FOLLOWS}`, path })
    } else if (first === undefined) {
      first = { label, ending }
    } else if (first.ending !== ending) {
      problems.push({
        message: `"${label}" ends on "${ending}" but "${first.label}" ends on "${first.ending}": a graph has one ending`,
        path,
      })
    }
  }
  return problems
}
