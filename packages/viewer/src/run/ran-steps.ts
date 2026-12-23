import type { StepKind } from '@bernard/contracts/step/step'
import type { Attempt } from './derive.ts'

/** The steps a lane ran, in the order of their first attempt: what it shows when the run's graph no longer reads. */
export const ranSteps = (attempts: Pick<Attempt, 'step'>[]): string[] => [...new Set(attempts.map((a) => a.step))]

export const ranKind = (attempts: Pick<Attempt, 'step' | 'kind'>[], step: string): StepKind =>
  attempts.some((a) => a.step === step && a.kind === 'command') ? 'command' : 'ai'
