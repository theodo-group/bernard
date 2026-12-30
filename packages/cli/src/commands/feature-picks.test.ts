import { DecisionId } from '@bernard/contracts/ids'
import { FeatureView } from '@bernard/orchestrator/status/feature-view'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { HOSTILE } from '#cli-test/helpers/hostile-text.ts'
import { pickAnswer } from './feature-picks.ts'

const asked: { message: string; placeholder?: string | undefined }[] = []

const prompts = {
  pick: async <Value>(_message: string, choices: { value: Value; label?: string }[]) => {
    const picked = choices.find(({ label }) => label?.includes('answer the decisions'))
    if (picked === undefined) {
      throw new Error('no choice to answer the decisions')
    }
    return picked.value
  },
  enter: async (message: string, options: { placeholder?: string } = {}) => {
    asked.push({ message, placeholder: options.placeholder })
    return 'GBP'
  },
}

describe('the answers the resume picker asks for', () => {
  it.for(HOSTILE)(
    "keeps the decision's id, question, choice and options on one line, %s spelled out",
    async ([, char, shown]) => {
      asked.length = 0
      const decision = {
        id: DecisionId.parse(`id${char}1`),
        question: `Which${char}currency?`,
        choice: `EUR${char}1`,
        why: 'The client invoices in euros.',
        options: [`USD${char}1`],
      }

      const answered = await pickAnswer(
        {
          view: new FeatureView({
            feature: id.FEATURE,
            upstream: { state: 'done' },
            tickets: [
              {
                ticket: id.SECOND_TICKET,
                state: 'waiting',
                step: id.defaultStep('implement'),
                on: 'answers',
                decisions: [decision],
              },
            ],
          }),
          lastActivity: new Date(0),
        },
        prompts,
      )

      expect(asked).toEqual([
        { message: `id${shown}1: Which${shown}currency?`, placeholder: `EUR${shown}1, USD${shown}1` },
      ])
      expect(answered).toEqual({
        ticket: id.SECOND_TICKET,
        event: { type: 'decisions.answered', answers: new Map([[decision.id, 'GBP']]) },
      })
    },
  )
})
