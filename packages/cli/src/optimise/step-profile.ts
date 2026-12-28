import type { Effort, ModelTier } from '@bernard/contracts/step/step'
import type { ReadLine } from '@bernard/orchestrator/record/layout'
import { settledOutcome } from '@bernard/orchestrator/record/layout'
import { decisionsByStep, type StepDecisions } from '@bernard/telemetry/runs/step-baselines'
import type { StepProfile } from '@bernard/viewer/shared/project'
import { roundMicro, sum } from '#cli/amounts.ts'
import { interventionStepsIn } from '#cli/project-page/interventions.ts'
import { type MachineTallies, profileMachines, tallyMachine } from './machine-profile.ts'

const P90 = 0.9

interface Tally {
  attempts: number
  firstAttempts: number
  firstPasses: number
  passes: number
  durations: number[]
  inputTokens: number[]
  outputTokens: number[]
  costs: number[]
  aiCredits: number[]
  models: Set<string>
  tiers: Set<ModelTier>
  efforts: Set<Effort>
  withoutModel: number
  machines: MachineTallies
  withoutMachine: number
}

function passedAttempts(lines: ReadLine[]): Set<string> {
  const passed = new Set<string>()
  for (const line of lines) {
    const settled = settledOutcome(line)
    if (settled?.outcome.result === 'passed') {
      passed.add(`${settled.step}\0${settled.attempt}`)
    }
  }
  return passed
}

const emptyTally = (): Tally => ({
  attempts: 0,
  firstAttempts: 0,
  firstPasses: 0,
  passes: 0,
  durations: [],
  inputTokens: [],
  outputTokens: [],
  costs: [],
  aiCredits: [],
  models: new Set(),
  tiers: new Set(),
  efforts: new Set(),
  withoutModel: 0,
  machines: new Map(),
  withoutMachine: 0,
})

type SessionLine = Extract<ReadLine, { kind: 'result' | 'crash' }>

function tallySession(tally: Tally, line: SessionLine): void {
  if (line.usage !== undefined) {
    tally.durations.push(line.usage.durationMs)
    if (line.usage.inputTokens !== undefined) {
      tally.inputTokens.push(line.usage.inputTokens)
    }
    if (line.usage.outputTokens !== undefined) {
      tally.outputTokens.push(line.usage.outputTokens)
    }
    if (line.usage.costUsd !== undefined) {
      tally.costs.push(line.usage.costUsd)
    }
    if (line.usage.aiCredits !== undefined) {
      tally.aiCredits.push(line.usage.aiCredits)
    }
  }
  if (!tallyMachine(tally.machines, line.usage)) {
    tally.withoutMachine += 1
  }
  if (line.model === undefined) {
    tally.withoutModel += 1
  } else {
    tally.models.add(line.model)
  }
  if (line.tier !== undefined) {
    tally.tiers.add(line.tier)
  }
  if (line.effort !== undefined) {
    tally.efforts.add(line.effort)
  }
}

function tallyRecord(tallies: Map<string, Tally>, lines: ReadLine[]): void {
  const passed = passedAttempts(lines)
  const passedSteps = new Set([...passed].map((key) => key.split('\0')[0]))
  const seen = new Set<string>()
  for (const line of lines) {
    if (line.kind !== 'result' && line.kind !== 'crash') {
      continue
    }
    const tally = tallies.get(line.step) ?? emptyTally()
    tallies.set(line.step, tally)
    tally.attempts += 1
    if (!seen.has(line.step)) {
      seen.add(line.step)
      tally.firstAttempts += 1
      tally.firstPasses += passed.has(`${line.step}\0${line.attempt}`) ? 1 : 0
      tally.passes += passedSteps.has(line.step) ? 1 : 0
    }
    tallySession(tally, line)
  }
}

function interventionsByStep(records: ReadLine[][]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const step of records.flatMap(interventionStepsIn)) {
    if (step !== undefined) {
      counts.set(step, (counts.get(step) ?? 0) + 1)
    }
  }
  return counts
}

export function profileSteps(records: ReadLine[][]): StepProfile[] {
  const tallies = new Map<string, Tally>()
  for (const lines of records) {
    tallyRecord(tallies, lines)
  }
  const interventions = interventionsByStep(records)
  const decisions = new Map<string, StepDecisions>(
    decisionsByStep(records.flat().flatMap((line) => (line.kind === 'decision' ? [line.decision] : []))),
  )
  return [...tallies]
    .map(([step, tally]): StepProfile => {
      const sorted = tally.durations.toSorted((a, b) => a - b)
      const [lowerMiddle, nearestRank] = [(sorted.length - 1) >> 1, Math.ceil(P90 * sorted.length) - 1]
      const decided = decisions.get(step)
      return {
        step,
        attempts: tally.attempts,
        firstPassRate: tally.firstPasses / tally.firstAttempts,
        passedAfterRetryRate: (tally.passes - tally.firstPasses) / tally.firstAttempts,
        notPassedRate: (tally.firstAttempts - tally.passes) / tally.firstAttempts,
        ...(sorted.length > 0 && { medianMs: sorted[lowerMiddle] ?? 0, p90Ms: sorted[nearestRank] ?? 0 }),
        totalMs: sum(sorted),
        ...(tally.inputTokens.length > 0 && { inputTokens: sum(tally.inputTokens) }),
        ...(tally.outputTokens.length > 0 && { outputTokens: sum(tally.outputTokens) }),
        ...(tally.costs.length > 0 && { costUsd: roundMicro(sum(tally.costs)) }),
        ...(tally.aiCredits.length > 0 && { aiCredits: roundMicro(sum(tally.aiCredits)) }),
        models: [...tally.models].toSorted(),
        tiers: [...tally.tiers].toSorted(),
        efforts: [...tally.efforts].toSorted(),
        withoutUsage: tally.attempts - sorted.length,
        withoutModel: tally.withoutModel,
        machines: profileMachines(tally.machines),
        withoutMachine: tally.withoutMachine,
        interventions: interventions.get(step) ?? 0,
        ...(decided !== undefined && { decisions: decided }),
      }
    })
    .toSorted((a, b) => b.totalMs - a.totalMs)
}
