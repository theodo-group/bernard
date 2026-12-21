import type { RecordLine } from '@bernard/orchestrator/record/layout'
import type { MachineProfile, Spread } from '@bernard/viewer/shared/project'

type Usage = Extract<RecordLine, { kind: 'result' | 'crash' }>['usage']

type Measured = NonNullable<NonNullable<Usage>['machine']>

interface MachineTally extends Measured {
  attempts: number
  cpuMs: number[]
  peakMemoryBytes: number[]
}

export type MachineTallies = Map<string, MachineTally>

export function tallyMachine(tallies: MachineTallies, usage: Usage): boolean {
  const machine = usage?.machine
  if (usage === undefined || machine === undefined) {
    return false
  }
  const key = [machine.runner, machine.platform, machine.method].join('\0')
  const tally = tallies.get(key) ?? { ...machine, attempts: 0, cpuMs: [], peakMemoryBytes: [] }
  tallies.set(key, tally)
  tally.attempts += 1
  if (usage.cpuMs !== undefined) {
    tally.cpuMs.push(usage.cpuMs)
  }
  if (usage.peakMemoryBytes !== undefined) {
    tally.peakMemoryBytes.push(usage.peakMemoryBytes)
  }
  return true
}

function spreadOf(values: number[]): Spread | undefined {
  const sorted = values.toSorted((a, b) => a - b)
  const median = sorted[(sorted.length - 1) >> 1]
  const max = sorted.at(-1)
  return median === undefined || max === undefined ? undefined : { median, max }
}

function profileOf({ runner, platform, method, attempts, cpuMs, peakMemoryBytes }: MachineTally): MachineProfile {
  const [cpu, peak] = [spreadOf(cpuMs), spreadOf(peakMemoryBytes)]
  return {
    runner,
    platform,
    method,
    attempts,
    withoutMeasure: { cpuMs: attempts - cpuMs.length, peakMemoryBytes: attempts - peakMemoryBytes.length },
    ...(cpu !== undefined && { cpuMs: cpu }),
    ...(peak !== undefined && { peakMemoryBytes: peak }),
  }
}

export const profileMachines = (tallies: MachineTallies): MachineProfile[] =>
  [...tallies].toSorted(([a], [b]) => a.localeCompare(b, 'en')).map(([, tally]) => profileOf(tally))
