import type { PastProgressLine } from '@bernard/contracts/record/record'
import type { RecordedGraph, RecordedStep } from '@bernard/contracts/record/recorded-pipeline'
import { BLOCK, DONE } from '@bernard/contracts/step/step'
import { settledOutcome } from '#orchestrator/record/layout.ts'

export interface Walk {
  done: boolean
  exhausted: string[]
  strays: string[]
}

type RecordedEvent = Extract<PastProgressLine, { kind: 'event' }>['event']

// Warning: this reads a record with no state machine, so it repeats what the machines decide: `history-matches-replay.test.ts`
// compares both on random runs.
export function walk(
  lines: PastProgressLine[],
  { graph, maxCrashes }: { graph: RecordedGraph; maxCrashes: number },
): Walk {
  const walker = new Walker(graph, maxCrashes)
  for (const line of lines) {
    walker.take(line)
  }
  return { done: walker.at === DONE, exhausted: [...walker.exhausted], strays: [...walker.strays] }
}

class Walker {
  at: string | undefined
  exhausted = new Set<string>()
  strays = new Set<string>()
  #failures = new Map<string, number>()
  #crashes = new Map<string, number>()
  #lanes = new Map<string, 'passed' | 'failed'>()
  #parked: string | undefined
  readonly #graph: RecordedGraph
  readonly #maxCrashes: number
  readonly #laneOf: Map<string, { parallel: string; lane: string }>

  constructor(graph: RecordedGraph, maxCrashes: number) {
    this.#graph = graph
    this.#maxCrashes = maxCrashes
    this.#laneOf = lanesOf(graph)
    this.#goTo(graph.start)
  }

  take(line: PastProgressLine): void {
    if (line.kind === 'event') {
      this.#takeEvent(line.event)
    } else if (line.kind === 'crash') {
      this.#crash(line.step)
    } else if (line.kind === 'result' || line.kind === 'scope') {
      this.#settle(line)
    }
  }

  #settle(line: Extract<PastProgressLine, { kind: 'result' | 'scope' }>): void {
    if (this.#graph.steps[line.step] === undefined) {
      this.strays.add(line.step)
      return
    }
    this.at = line.step
    const result = settledOutcome(line)?.outcome.result
    if (result === 'passed') {
      this.#pass(line.step)
    } else if (result === 'failed') {
      this.#fail(line.step)
    }
  }

  #crash(step: string): void {
    if (this.#graph.steps[step] === undefined) {
      this.strays.add(step)
      return
    }
    this.at = step
    const crashes = (this.#crashes.get(step) ?? 0) + 1
    this.#crashes.set(step, crashes)
    if (crashes > this.#maxCrashes && this.#laneOf.has(step)) {
      this.#fail(step)
    }
  }

  #pass(name: string): void {
    this.#failures.delete(name)
    this.#crashes.delete(name)
    const target = this.#graph.steps[name]?.onPass
    if (this.#leavesLane(name, target)) {
      this.#endLane(name, 'passed')
    } else {
      this.#goTo(target)
    }
  }

  #fail(name: string): void {
    const step = this.#graph.steps[name]
    this.#crashes.delete(name)
    if (step?.onPass === undefined && this.#laneOf.has(name)) {
      this.#endLane(name, 'failed')
      return
    }
    const failures = this.#failures.get(name) ?? 0
    if (failures < (step?.maxFailures ?? this.#graph.maxFailures)) {
      this.#failures.set(name, failures + 1)
      return
    }
    this.exhausted.add(name)
    const target = step?.onExhausted ?? BLOCK
    if (target === BLOCK) {
      this.#parked = name
      this.#lanes.clear()
      return
    }
    this.#failures.delete(name)
    if (this.#leavesLane(name, target)) {
      this.#endLane(name, 'failed')
    } else {
      this.#goTo(target)
    }
  }

  #leavesLane(name: string, target: string | undefined): boolean {
    const lane = this.#laneOf.get(name)
    return lane !== undefined && (target === undefined || target === DONE || target === lane.parallel)
  }

  #endLane(name: string, result: 'passed' | 'failed'): void {
    const lane = this.#laneOf.get(name)
    if (lane === undefined) {
      return
    }
    this.#lanes.set(lane.lane, result)
    const lanes = this.#graph.steps[lane.parallel]?.parallel ?? []
    const results = lanes.map((each) => this.#lanes.get(each))
    if (results.includes(undefined)) {
      return
    }
    for (const each of lanes) {
      this.#lanes.delete(each)
    }
    this.at = lane.parallel
    if (results.includes('failed')) {
      this.#fail(lane.parallel)
    } else {
      this.#pass(lane.parallel)
    }
  }

  #goTo(target: string | undefined): void {
    this.at = target
    const step = target === undefined ? undefined : this.#graph.steps[target]
    if (step?.gate === true && step.policy === 'decide-and-log' && step.onPass !== target) {
      this.#goTo(step.onPass)
    }
  }

  #takeEvent(event: RecordedEvent): void {
    switch (event.type) {
      case 'fresh':
        this.exhausted.clear()
        this.#failures.clear()
        this.#crashes.clear()
        this.#lanes.clear()
        this.#parked = undefined
        this.#goTo(this.#graph.start)
        return
      case 'gate.approved':
      case 'pr.merged':
      case 'step.completed':
        this.#approve()
        return
      case 'gate.changesRequested':
        this.#requestChanges(event.step)
        return
      case 'block':
        this.#parked = event.step ?? this.at
        this.at = this.#parked
        return
      case 'retry':
        this.#refill(event.from)
        return
      case 'allow':
        this.#refill(undefined)
        return
      default:
    }
  }

  #approve(): void {
    const gateLane = this.#openGateLane()
    if (gateLane !== undefined) {
      this.#endLane(gateLane, 'passed')
    } else if (this.at !== undefined) {
      this.#pass(this.at)
    }
  }

  #requestChanges(step: string | undefined): void {
    const gateLane = this.#openGateLane()
    if (gateLane !== undefined) {
      this.#endLane(gateLane, 'failed')
      return
    }
    const gate = step ?? this.at
    this.#goTo((gate === undefined ? undefined : this.#graph.steps[gate]?.onChanges) ?? gate)
  }

  #openGateLane(): string | undefined {
    const parallel = this.at === undefined ? undefined : (this.#laneOf.get(this.at)?.parallel ?? this.at)
    const lanes = parallel === undefined ? undefined : this.#graph.steps[parallel]?.parallel
    return lanes?.find((lane) => this.#graph.steps[lane]?.gate === true && !this.#lanes.has(lane))
  }

  #refill(from: string | undefined): void {
    if (this.#parked !== undefined) {
      this.#refillStep(this.#laneOf.get(this.#parked)?.parallel ?? this.#parked)
    }
    if (from !== undefined) {
      this.#refillStep(from)
      this.#lanes.clear()
      this.at = from
    }
    this.#parked = undefined
    this.#crashes.clear()
  }

  #refillStep(name: string): void {
    this.#failures.delete(name)
    for (const [leaf, { parallel }] of this.#laneOf) {
      if (parallel === name) {
        this.#failures.delete(leaf)
      }
    }
  }
}

function nextSteps(step: RecordedStep): string[] {
  const failed = typeof step.onFail === 'object' ? Object.values(step.onFail) : [step.onFail]
  return [step.onPass, ...failed, step.onExhausted].flatMap((target) => target ?? [])
}

function lanesOf(graph: RecordedGraph): Map<string, { parallel: string; lane: string }> {
  const found = new Map<string, { parallel: string; lane: string }>()
  const visit = (name: string, at: { parallel: string; lane: string }): void => {
    const step = graph.steps[name]
    if (step === undefined || name === at.parallel || found.has(name)) {
      return
    }
    found.set(name, at)
    for (const target of nextSteps(step)) {
      visit(target, at)
    }
  }
  for (const [parallel, { parallel: lanes = [] }] of Object.entries(graph.steps)) {
    for (const lane of lanes) {
      visit(lane, { parallel, lane })
    }
  }
  return found
}
