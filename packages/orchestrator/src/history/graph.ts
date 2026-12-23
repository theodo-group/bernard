import { CALL_SEPARATOR } from '@bernard/contracts/pipeline/segment-call'
import type { RecordedGraph, RecordedSegments, RecordedStep } from '@bernard/contracts/record/recorded-pipeline'

export function expandRecorded(graph: RecordedGraph, segments: RecordedSegments): RecordedGraph {
  const entry = (target: string): string => {
    const call = graph.steps[target]?.segment
    const start = call === undefined ? undefined : segments[call]?.start
    return start === undefined ? target : `${target}${CALL_SEPARATOR}${start}`
  }
  const steps: Record<string, RecordedStep> = {}
  for (const [name, step] of Object.entries(graph.steps)) {
    if (step.segment === undefined) {
      steps[name] = retarget(step, entry)
      continue
    }
    const inner = segments[step.segment]?.steps ?? {}
    const inside = (target: string) =>
      Object.hasOwn(inner, target) ? `${name}${CALL_SEPARATOR}${target}` : entry(step.exits[target] ?? target)
    for (const [innerName, innerStep] of Object.entries(inner)) {
      steps[`${name}${CALL_SEPARATOR}${innerName}`] = retarget(
        { ...innerStep, handoff: innerStep.handoff ?? innerName },
        inside,
      )
    }
  }
  return { ...graph, steps, ...(graph.start !== undefined && { start: entry(graph.start) }) }
}

function retarget(step: RecordedStep, to: (target: string) => string): RecordedStep {
  const moved = (target: string | undefined) => (target === undefined ? undefined : to(target))
  return {
    ...step,
    parallel: step.parallel?.map(to),
    onPass: moved(step.onPass),
    onFail:
      typeof step.onFail === 'object'
        ? Object.fromEntries(Object.entries(step.onFail).map(([key, target]) => [key, to(target)]))
        : moved(step.onFail),
    onChanges: moved(step.onChanges),
    onExhausted: moved(step.onExhausted),
  }
}
