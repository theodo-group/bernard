import { describe, expect, it } from 'vitest'
import type { StepRow } from '#viewer/shared/project.ts'
import { i18n } from '#viewer/src/i18n/i18n.ts'
import { markStepKinds, STEP_KINDS } from './step-kinds.ts'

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
      row('implement', { kind: 'agent', stepKind: 'ai' }),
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

  it('names each step kind in the language of the page, its mark the same in both', () => {
    expect(Object.values(STEP_KINDS).map(({ mark, label }) => `${mark} ${i18n.getFixedT('en')(label)}`)).toEqual([
      '✨ AI step',
      '💻 command step',
      '👤 human step',
    ])
    expect(Object.values(STEP_KINDS).map(({ mark, label }) => `${mark} ${i18n.getFixedT('fr')(label)}`)).toEqual([
      '✨ étape IA',
      '💻 étape commande',
      '👤 étape humaine',
    ])
  })
})
