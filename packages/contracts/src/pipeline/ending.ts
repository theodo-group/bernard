import type { Problem } from '#contracts/problem.ts'
import { type DeliveryStep, DONE, edgesOf, isAgent, isGate } from '#contracts/step/step.ts'
import type { DeliveryGraph } from './graph.ts'
import { CALL_SEPARATOR } from './segment-call.ts'

export const MERGE = 'merge'
export const READY_FOR_REVIEW = 'ready-for-review'
export const REPORT = 'report'

export const ENDINGS = [MERGE, READY_FOR_REVIEW, REPORT] as const

export type Ending = (typeof ENDINGS)[number]

export const TICKET_ENDINGS = [MERGE, REPORT] as const satisfies readonly Ending[]

type Ended = Pick<DeliveryGraph, 'steps' | 'origins'>

function endingOfStep(graph: Ended, { name, step }: { name: string; step: DeliveryStep }): Ending | undefined {
  const segment = graph.origins?.[name]?.segment
  if (segment === MERGE || segment === READY_FOR_REVIEW) {
    return segment
  }
  if (!isAgent(step)) {
    return undefined
  }
  return name.split(CALL_SEPARATOR).at(-1) === REPORT ? REPORT : undefined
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

export function reportStepOf(graph: Ended): string | undefined {
  const [first] = closers(graph)
  return first !== undefined && endingOfStep(graph, first) === REPORT ? first.name : undefined
}

function follows(allowed: readonly Ending[]): string {
  const segments = allowed.filter((ending) => ending !== REPORT).map((ending) => `"${ending}"`)
  return `DONE follows a call to the segment ${segments.join(' or ')}, or an agent step named "${REPORT}"`
}

function refusedEnding(ending: Ending): string {
  return `"${ending}" cannot end a ticket graph: follow it with a gate and "${MERGE}", or with "${REPORT}"`
}

export function endingProblems(graph: Ended, { allowed }: { allowed: readonly Ending[] }): Problem[] {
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
      problems.push({ message: `"${label}" ${what}: ${follows(allowed)}`, path })
    } else if (!allowed.includes(ending)) {
      problems.push({ message: refusedEnding(ending), path })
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

export function reportProblems(graph: Ended): Problem[] {
  const reports = closers(graph).filter(({ name, step }) => endingOfStep(graph, { name, step }) === REPORT)
  const offPass = reports.flatMap(({ label, step, path }) =>
    edgesOf(step).some(({ field, target }) => target === DONE && field[0] !== 'onPass')
      ? [
          {
            message: `"${label}" must reach DONE only through onPass: a report that fails or runs out of tries leaves no report for the tickets that depend on it`,
            path,
          },
        ]
      : [],
  )
  const extra = reports.slice(1).flatMap(({ label, path }) => [
    {
      message: `"${label}" is a second report: a ticket graph has one report step, which the tickets that depend on it read`,
      path,
    },
  ])
  return [...offPass, ...extra]
}
