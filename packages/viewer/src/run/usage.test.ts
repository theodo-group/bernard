import { describe, expect, it } from 'vitest'
import { formatFor } from '#viewer/src/format-for.ts'
import type { Usage } from './trace.ts'
import { machineUsageLabel, usageLabel, usageOf } from './usage.ts'

const en = formatFor('en')
const fr = formatFor('fr')

const attempt = (usage?: Usage) => ({ usage })

const LOCAL = { runner: 'local', platform: 'linux', method: 'pss-smaps' } as const

describe('the usage of a run', () => {
  it('sums each field over the attempts that report it', () => {
    const total = usageOf([
      attempt({ durationMs: 1000, inputTokens: 100, outputTokens: 10, costUsd: 0.5 }),
      attempt({ durationMs: 2000, inputTokens: 50, costUsd: 0.25 }),
      attempt(),
    ])
    expect(total).toEqual({ durationMs: 3000, inputTokens: 150, outputTokens: 10, costUsd: 0.75 })
  })

  it('leaves absent a field no attempt reports, never 0', () => {
    expect(usageOf([attempt({ durationMs: 1000, aiCredits: 2.5 }), attempt({ durationMs: 500 })])).toEqual({
      durationMs: 1500,
      aiCredits: 2.5,
    })
  })

  it('sums the CPU time over the attempts that report it, and carries no peak of memory', () => {
    const total = usageOf([
      attempt({ durationMs: 1000, cpuMs: 4000, peakMemoryBytes: 300_000_000, machine: LOCAL }),
      attempt({ durationMs: 1000, cpuMs: 1500, peakMemoryBytes: 700_000_000, machine: LOCAL }),
      attempt({ durationMs: 1000, peakMemoryBytes: 200_000_000, machine: LOCAL }),
    ])
    expect(total).toEqual({ durationMs: 3000, cpuMs: 5500 })
  })

  it('carries no peak of memory for attempts measured on two machines', () => {
    const total = usageOf([
      attempt({ durationMs: 1000, peakMemoryBytes: 300_000_000, machine: LOCAL }),
      attempt({
        durationMs: 1000,
        peakMemoryBytes: 700_000_000,
        machine: { runner: 'local', platform: 'macos', method: 'footprint' },
      }),
    ])
    expect(total).toEqual({ durationMs: 2000 })
  })

  it('keeps the CPU time of measured attempts beside attempts measured before machine usage', () => {
    const total = usageOf([
      attempt({ durationMs: 1000, inputTokens: 100, costUsd: 0.5 }),
      attempt({ durationMs: 2000, inputTokens: 50, cpuMs: 800, peakMemoryBytes: 90_000_000, machine: LOCAL }),
    ])
    expect(total).toEqual({ durationMs: 3000, inputTokens: 150, costUsd: 0.5, cpuMs: 800 })
  })

  it('leaves the CPU time absent when no attempt reports it, never 0', () => {
    expect(usageOf([attempt({ durationMs: 1000, costUsd: 0.5 }), attempt({ durationMs: 500 })])).toEqual({
      durationMs: 1500,
      costUsd: 0.5,
    })
  })

  it('is absent when no attempt has a usage, as a run still going or recorded before usage', () => {
    expect(usageOf([attempt(), attempt()])).toBeUndefined()
    expect(usageOf([])).toBeUndefined()
  })
})

describe('wording a usage', () => {
  it('words the tokens, the dollars and the AI credits it has', () => {
    expect(usageLabel({ durationMs: 1, inputTokens: 3000, outputTokens: 500, costUsd: 1.234 }, en)).toBe(
      '3.5K tok · $1.23',
    )
    expect(usageLabel({ durationMs: 1, aiCredits: 1.234 }, en)).toBe('1.23 AIC')
    expect(usageLabel({ durationMs: 1 }, en)).toBe('')
  })

  it('words the CPU time and the peak of memory after the tokens and the dollars', () => {
    expect(
      usageLabel(
        {
          durationMs: 1,
          inputTokens: 3000,
          outputTokens: 500,
          costUsd: 1.234,
          cpuMs: 125_000,
          peakMemoryBytes: 512_300_000,
          machine: LOCAL,
        },
        en,
      ),
    ).toBe('3.5K tok · $1.23 · 2 min 05 CPU · peak 512 MB')
  })

  it('words a peak of a gigabyte or more in GB', () => {
    expect(usageLabel({ durationMs: 1, peakMemoryBytes: 999_400_000, machine: LOCAL }, en)).toBe('peak 999 MB')
    expect(usageLabel({ durationMs: 1, peakMemoryBytes: 999_600_000, machine: LOCAL }, en)).toBe('peak 1.0 GB')
    expect(usageLabel({ durationMs: 1, peakMemoryBytes: 2_340_000_000, machine: LOCAL }, en)).toBe('peak 2.3 GB')
  })

  it('words a CPU time alone, without a peak, and a peak alone, without a CPU time', () => {
    expect(usageLabel({ durationMs: 1, cpuMs: 42_000, machine: LOCAL }, en)).toBe('42 s CPU')
    expect(usageLabel({ durationMs: 1, peakMemoryBytes: 64_000_000, machine: LOCAL }, en)).toBe('peak 64 MB')
  })

  it('words no machine figure for an attempt measured with none, never 0', () => {
    expect(usageLabel({ durationMs: 1, costUsd: 0.5 }, en)).toBe('$0.50')
    expect(machineUsageLabel({ durationMs: 1, costUsd: 0.5 }, en)).toBe('')
    expect(machineUsageLabel(undefined, en)).toBe('')
  })

  it('words only the CPU time and the peak of memory for an attempt’s tooltip', () => {
    expect(
      machineUsageLabel({ durationMs: 1, costUsd: 0.5, cpuMs: 3000, peakMemoryBytes: 128_000_000, machine: LOCAL }, en),
    ).toBe('3 s CPU · peak 128 MB')
  })

  it('words a usage in the language of the format it is given', () => {
    expect(usageLabel({ durationMs: 1, costUsd: 1.5, aiCredits: 1.234 }, fr)).toBe('1,50\u00a0$ · 1,23 AIC')
    expect(usageLabel({ durationMs: 1, cpuMs: 42_000, peakMemoryBytes: 64_000_000, machine: LOCAL }, fr)).toBe(
      '42 s CPU · pic 64 Mo',
    )
    expect(usageLabel({ durationMs: 1, costUsd: 1.5, aiCredits: 1.234 }, en)).toBe('$1.50 · 1.23 AIC')
  })
})
