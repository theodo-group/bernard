import { type PairedLine, pairResults, parseLogLine } from '@bernard/telemetry/log-line'
import { describe, expect, it } from 'vitest'
import { isShown, logKinds } from './log-filter.ts'

const lines = pairResults(
  [
    '▶ session x',
    'I read the plan.',
    '→ Bash#111111 pnpm test',
    '✗#111111 2 failed ⏎ invoices.test.ts',
    '→ Read#222222 src/invoices.ts',
    '←#222222 export const total = 1',
    '│ → Read#333333 docs/plan.md',
    '│ The plan is clear.',
  ].map(parseLogLine),
).filter((line): line is PairedLine => line !== null)

const shown = (filter: { query?: string; kinds?: string[] }) =>
  lines.filter((line) => isShown(line, { query: '', kinds: [], ...filter })).map((line) => lines.indexOf(line))

describe('filtering a session log', () => {
  it('counts each kind the log holds, the tools by use', () => {
    expect(logKinds(lines)).toEqual([
      { kind: 'texte', count: 1 },
      { kind: 'échecs', count: 1 },
      { kind: 'sous-agents', count: 2 },
      { kind: 'Read', count: 2 },
      { kind: 'Bash', count: 1 },
    ])
  })

  it('shows every line with no filter', () => {
    expect(shown({})).toEqual([0, 1, 2, 3, 4, 5])
  })

  it('shows the lines of any kind picked', () => {
    expect(shown({ kinds: ['texte', 'échecs'] })).toEqual([1, 2])
    expect(shown({ kinds: ['Read'] })).toEqual([3, 4])
  })

  it('finds a text in a call, its output or the agent’s words, whatever the case', () => {
    expect(shown({ query: 'INVOICES' })).toEqual([2, 3])
    expect(shown({ query: 'plan' })).toEqual([1, 4, 5])
  })

  it('finds a text only among the kinds picked', () => {
    expect(shown({ query: 'plan', kinds: ['sous-agents'] })).toEqual([4, 5])
  })
})
