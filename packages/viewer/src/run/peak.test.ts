import { describe, expect, it } from 'vitest'
import { runPeaks } from './peak.ts'
import type { Usage } from './trace.ts'

const LOCAL = { runner: 'local', platform: 'linux', method: 'pss-smaps' } as const
const CODER = { runner: 'coder', platform: 'linux', method: 'pss-smaps' } as const
const MACOS = { runner: 'local', platform: 'macos', method: 'footprint' } as const

const at = (minute: number) => `2026-11-04T09:${String(minute).padStart(2, '0')}:00.000Z`

const attempt = (
  [from, to]: [number, number],
  usage: Partial<Usage> = {},
): { startedAt: string; endedAt?: string; usage?: Usage } => ({
  startedAt: at(from),
  endedAt: at(to),
  usage: { durationMs: (to - from) * 60_000, ...usage },
})

const measured = (interval: [number, number], peakMemoryBytes: number) =>
  attempt(interval, { peakMemoryBytes, machine: LOCAL })

describe('the peak of memory of a run', () => {
  it('adds up the peaks of attempts that overlap', () => {
    expect(runPeaks([measured([0, 10], 300), measured([5, 15], 500), measured([8, 12], 200)])).toEqual([
      { machine: LOCAL, bytes: 1000 },
    ])
  })

  it('takes the highest peak of attempts that never overlap', () => {
    expect(runPeaks([measured([0, 10], 300), measured([11, 20], 700), measured([21, 30], 400)])).toEqual([
      { machine: LOCAL, bytes: 700 },
    ])
  })

  it('takes the highest sum over time, not the sum of all the attempts that overlap one another', () => {
    expect(runPeaks([measured([0, 10], 300), measured([5, 15], 500), measured([12, 20], 400)])).toEqual([
      { machine: LOCAL, bytes: 900 },
    ])
  })

  it('adds up an attempt that starts the minute another ends, as their intervals meet', () => {
    expect(runPeaks([measured([0, 10], 300), measured([10, 20], 500)])).toEqual([{ machine: LOCAL, bytes: 800 }])
  })

  it('never sums attempts of different methods, platforms or runners, giving each group its own peak', () => {
    expect(
      runPeaks([
        attempt([0, 10], { peakMemoryBytes: 300, machine: LOCAL }),
        attempt([0, 10], { peakMemoryBytes: 500, machine: MACOS }),
        attempt([0, 10], { peakMemoryBytes: 200, machine: CODER }),
        attempt([5, 15], { peakMemoryBytes: 100, machine: LOCAL }),
      ]),
    ).toEqual([
      { machine: MACOS, bytes: 500 },
      { machine: LOCAL, bytes: 400 },
      { machine: CODER, bytes: 200 },
    ])
  })

  it('leaves out attempts with no peak of memory, those still running and those recorded before machine usage', () => {
    expect(
      runPeaks([
        measured([0, 10], 300),
        attempt([0, 10], { cpuMs: 5000, machine: LOCAL }),
        attempt([0, 10], { costUsd: 0.5 }),
        { startedAt: at(0), usage: { durationMs: 0, peakMemoryBytes: 900, machine: LOCAL } },
        { startedAt: at(0), endedAt: at(10) },
      ]),
    ).toEqual([{ machine: LOCAL, bytes: 300 }])
  })

  it('has no peak when no attempt reports one', () => {
    expect(runPeaks([attempt([0, 10], { costUsd: 0.5 }), { startedAt: at(0) }])).toEqual([])
    expect(runPeaks([])).toEqual([])
  })
})
