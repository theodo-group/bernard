import { describe, expect, it } from 'vitest'
import { ranKind, ranSteps } from './ran-steps.ts'

const attempts = [
  { step: 'implement', kind: 'agent' as const },
  { step: 'lint', kind: 'command' as const },
  { step: 'implement', kind: 'agent' as const },
  { step: 'code-review', kind: undefined },
]

describe('the steps a lane ran, when its graph no longer reads', () => {
  it('are in the order of their first attempt, each once', () => {
    expect(ranSteps(attempts)).toEqual(['implement', 'lint', 'code-review'])
  })

  it('run a command where an attempt ran one, and an AI session otherwise', () => {
    expect(['implement', 'lint', 'code-review'].map((step) => ranKind(attempts, step))).toEqual(['ai', 'command', 'ai'])
  })
})
