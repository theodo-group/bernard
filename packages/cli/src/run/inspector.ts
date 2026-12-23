import type { Waiting } from '@bernard/contracts/record/snapshot'
import type { WaitingView } from '@bernard/orchestrator/status/standing'
import {
  type ActorSnapshot,
  activePaths,
  insideGraph,
  pipelineSnapshot,
  viewOf,
  waitingOf,
} from '@bernard/orchestrator/status/status'
import type { RunWriter } from '@bernard/telemetry/telemetry'
import type { TraceEntry } from '@bernard/telemetry/trace'
import type { InspectionEvent } from 'xstate'

export function pipelineInspector(
  telemetry: RunWriter,
  {
    trace,
    say,
    warn,
  }: { trace: (event: TraceEntry) => void; say: (line: string) => void; warn: (line: string) => void },
): (event: InspectionEvent) => void {
  const lastTraced = new Map<string, string>()
  const decisionsSeen = new Map<string, number>()
  const unwritable = new Set<string>()
  const writeSnapshot = (snapshot: ActorSnapshot) => {
    const { status, value, context } = snapshot
    // Leaves out the pipeline every context repeats.
    const { actorId, pipeline: _, steps, ...rest } = context
    const id = actorId.machineId
    // Warning: XState calls the inspector outside its own error handling: a throw here would reach the event's sender.
    try {
      const waiting = waitingOf(snapshot)
      telemetry.snapshot(id, {
        status,
        value,
        context: {
          ...actorId,
          ...rest,
          steps: Object.fromEntries(
            Object.entries(steps).map(([step, { answers, ...state }]) => [
              step,
              { ...state, ...(answers !== undefined && { answers: Object.fromEntries(answers) }) },
            ]),
          ),
        },
        ...(waiting !== undefined && { waiting: snapshotWaiting(waiting) }),
      })
    } catch (error) {
      if (!unwritable.has(id)) {
        warn(`${id}'s snapshots are not written: ${String(error)}`)
      }
      unwritable.add(id)
    }
  }
  const traceState = (snapshot: ActorSnapshot) => {
    const { actorId } = snapshot.context
    const id = actorId.machineId
    const paths = (actorId.ticket === undefined ? activePaths(snapshot.value) : insideGraph(snapshot.value)).join(', ')
    if (!paths) {
      return
    }
    const view = viewOf(snapshot)
    const traced = JSON.stringify([paths, view])
    if (lastTraced.get(id) !== traced) {
      lastTraced.set(id, traced)
      trace({ type: 'state', actor: id, paths, view })
    }
  }
  const traceDecisions = (id: string, decisions: ActorSnapshot['context']['decisions']) => {
    for (const decision of decisions.slice(decisionsSeen.get(id) ?? 0)) {
      trace({ type: 'decision', actor: id, decision })
      say(`${id}: ${decisionLine(decision)}`)
    }
    decisionsSeen.set(id, decisions.length)
  }
  return (event: InspectionEvent) => {
    const snapshot = pipelineSnapshot(event)
    if (snapshot === undefined) {
      return
    }
    writeSnapshot(snapshot)
    traceState(snapshot)
    traceDecisions(snapshot.context.actorId.machineId, snapshot.context.decisions)
  }
}

function snapshotWaiting({ state: _, ...waiting }: WaitingView): Waiting {
  return waiting
}

type TracedDecision = ActorSnapshot['context']['decisions'][number]

const AGENT_DECISION: Record<Extract<TracedDecision, { kind: 'agent' }>['status'], string> = {
  'taken-alone': 'decided without a human',
  confirmed: 'decision kept by a human',
  changed: 'decision changed by a human',
}

function decisionLine(decision: TracedDecision): string {
  const what = decision.kind === 'agent' ? AGENT_DECISION[decision.status] : 'decided without a human'
  return `${decision.step} ${what}: ${decision.detail}`
}
