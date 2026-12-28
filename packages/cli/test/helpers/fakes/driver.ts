import type { HarnessDriver } from '@bernard/orchestrator/ports'
import type { StepOutcome } from '@bernard/orchestrator/step/step'

export const outcome: StepOutcome = { result: 'passed', decisions: [] }

/** A harness whose session runs nothing and passes. */
export const driver: HarnessDriver = {
  command: () => [],
  model: () => undefined,
  effort: () => undefined,
  environment: () => ({}),
  answer: () => ({ outcome, handoff: {} }),
  readable: () => ({}),
}
