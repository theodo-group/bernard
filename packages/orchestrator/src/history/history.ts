import { ActorId } from '@bernard/contracts/actor-id'
import type { FeatureName, TicketId } from '@bernard/contracts/ids'
import type { PastProgressLine, PastStart } from '@bernard/contracts/record/record'
import type { RecordedGraph, RecordedPipeline } from '@bernard/contracts/record/recorded-pipeline'
import { TICKETS_STEP } from '@bernard/contracts/step/step'
import { parsePast, parseProgress } from '#orchestrator/record/layout.ts'
import { lastPassedTicketsAttempt } from '#orchestrator/record/records.ts'
import { expandRecorded } from './graph.ts'
import { type Walk, walk } from './walk.ts'

export interface History {
  start: PastStart
  feature: PastProgressLine[]
  tickets: Record<TicketId, PastProgressLine[]>
}

export async function readHistory(
  feature: FeatureName,
  read: (actorId: ActorId) => Promise<string | undefined>,
): Promise<History | undefined> {
  const actorId = new ActorId(feature)
  const text = await read(actorId)
  if (text === undefined || text.trim() === '') {
    return undefined
  }
  const { start, lines } = parsePast(text, actorId)
  const tickets: History['tickets'] = {}
  for (const { id } of lastPassedTicketsAttempt(lines)?.tickets ?? []) {
    const ticketActorId = ActorId.forTicket(feature, id)
    tickets[id] = parseProgress((await read(ticketActorId)) ?? '', ticketActorId)
  }
  return { start, feature: lines, tickets }
}

export interface Outcome {
  ended: boolean
  done: TicketId[]
  exhausted: Record<TicketId, string[]>
  strays: Record<TicketId, string[]>
}

function walkOver(
  lines: PastProgressLine[],
  { graph, pipeline }: { graph: RecordedGraph; pipeline: RecordedPipeline },
): Walk {
  return walk(lines, {
    graph: expandRecorded(graph, pipeline.delivery.segments),
    maxCrashes: pipeline.maxCrashes,
  })
}

function ticketWalks({ start: { pipeline }, feature, tickets }: History): [TicketId, Walk][] {
  const graphs = pipeline.delivery.graphs
  const [first = { steps: {}, maxFailures: 0 }] = Object.values(graphs)
  return (lastPassedTicketsAttempt(feature)?.tickets ?? []).map(({ id, graph: name = '' }) => [
    id,
    walkOver(tickets[id] ?? [], { graph: graphs[name] ?? first, pipeline }),
  ])
}

function downstreamEnded({ start: { pipeline }, feature }: History): boolean {
  if (pipeline.downstream === undefined) {
    return true
  }
  const created = feature.findLastIndex((line) => 'step' in line && line.step === TICKETS_STEP)
  return walkOver(feature.slice(created + 1), { graph: pipeline.downstream, pipeline }).done
}

function upstreamEnded({ start: { pipeline }, feature }: History): boolean {
  return walkOver(feature, { graph: pipeline.upstream, pipeline }).done
}

const stepsOf = (walks: [TicketId, Walk][], field: 'exhausted' | 'strays'): Record<TicketId, string[]> =>
  Object.fromEntries(walks.flatMap(([id, walked]) => (walked[field].length === 0 ? [] : [[id, walked[field]]])))

export function outcomeOf(history: History): Outcome {
  const { feature } = history
  const landed = new Set(feature.flatMap((line) => (line.kind === 'landed' ? [line.ticket] : [])))
  const walks = ticketWalks(history)
  const done = walks.filter(([id, walked]) => walked.done || landed.has(id)).map(([id]) => id)
  const ended =
    lastPassedTicketsAttempt(feature) === undefined
      ? upstreamEnded(history)
      : done.length === walks.length && downstreamEnded(history)
  return {
    ended,
    done,
    exhausted: stepsOf(walks, 'exhausted'),
    strays: stepsOf(walks, 'strays'),
  }
}

export function stepsHandingOff({ start: { pipeline } }: History, handoff: string): Set<string> {
  const { upstream, delivery, downstream } = pipeline
  const graphs = [upstream, ...Object.values(delivery.graphs), ...(downstream === undefined ? [] : [downstream])]
  return new Set(
    graphs.flatMap((graph) =>
      Object.entries(expandRecorded(graph, pipeline.delivery.segments).steps).flatMap(([name, step]) =>
        step.gate !== true && step.parallel === undefined && (step.handoff ?? name) === handoff ? [name] : [],
      ),
    ),
  )
}
