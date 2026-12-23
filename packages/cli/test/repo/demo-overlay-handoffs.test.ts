import { fileURLToPath } from 'node:url'
import type { FactoryConfig } from '@bernard/contracts/config'
import { HandoffName } from '@bernard/contracts/ids'
import { checkAnswer } from '@bernard/contracts/step/answer'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadTeamConfig } from '#cli/config.ts'

const REPO = fileURLToPath(new URL('../../../..', import.meta.url))
const MEASURE = HandoffName.parse('measure')

const measureAnswer = (sourceUrl: string) => ({
  outcome: { result: 'passed', decisions: [] },
  handoff: {
    figures: [{ what: 'monthly totals, 100,000 expenses', value: '42 ms' }],
    sourceUrl,
  },
})

describe("the demo app's measure handoff", () => {
  let config: FactoryConfig

  beforeAll(async () => {
    config = await loadTeamConfig(`${REPO}/demo/app/.factory`)
  })

  it('takes an https URL as the source of the measure', () => {
    const answer = checkAnswer(
      { handoff: MEASURE, overlay: config.handoffs },
      measureAnswer('https://github.com/theodo-group/bernard/issues/91'),
    )
    expect(answer.handoff).toEqual({
      figures: [{ what: 'monthly totals, 100,000 expenses', value: '42 ms' }],
      sourceUrl: 'https://github.com/theodo-group/bernard/issues/91',
    })
  })

  it('refuses a javascript URL as the source of the measure', () => {
    expect(() =>
      checkAnswer({ handoff: MEASURE, overlay: config.handoffs }, measureAnswer('javascript:alert(1)')),
    ).toThrow(/does not match the handoff "measure"[\s\S]*sourceUrl/)
  })

  it('refuses an ftp URL as the source of the measure', () => {
    expect(() =>
      checkAnswer({ handoff: MEASURE, overlay: config.handoffs }, measureAnswer('ftp://example.com/measure')),
    ).toThrow(/does not match the handoff "measure"[\s\S]*sourceUrl/)
  })
})
