import { describe, expect, it } from 'vitest'
import type { StepRow } from '../../../shared/project.ts'
import { markStepKinds } from './step-kinds.ts'

const row = (step: string, kinds: Pick<StepRow, 'kind' | 'stepKind'>): StepRow => ({
  pipeline: 'full',
  graph: 'ticket',
  step,
  ...kinds,
})

describe('markStepKinds', () => {
  it('marks an AI step, a command step and a human step, and leaves the states that are no step', () => {
    const mermaid = [
      'stateDiagram-v2',
      '  state "implement" as t_implement',
      '  state "checks" as t_checks {',
      '    state "ENTER" as t_checks_ENTER',
      '  }',
      '  state "human-review" as t_human_review',
      '  t_implement --> t_checks : passed',
    ].join('\n')
    const steps = [
      row('implement', { kind: 'skill', stepKind: 'ai' }),
      row('checks', { kind: 'command', stepKind: 'command' }),
      row('human-review', { kind: 'gate', stepKind: 'human' }),
    ]
    expect(markStepKinds(mermaid, steps)).toBe(
      [
        'stateDiagram-v2',
        '  state "✨ implement" as t_implement',
        '  state "💻 checks" as t_checks {',
        '    state "ENTER" as t_checks_ENTER',
        '  }',
        '  state "👤 human-review" as t_human_review',
        '  t_implement --> t_checks : passed',
      ].join('\n'),
    )
  })

  it('leaves a parallel step, which has no step kind, unmarked', () => {
    expect(markStepKinds('  state "checks" as t_checks {', [row('checks', { kind: 'parallel' })])).toBe(
      '  state "checks" as t_checks {',
    )
  })
})
