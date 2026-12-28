import { isLivePrompt, type Prompt, type PromptParams, type PromptRecord } from '#contracts/prompt/prompt.ts'
import { isAgent, type SegmentAgentStep } from '#contracts/step/step.ts'
import { thrownMessage } from '#contracts/thrown-message.ts'
import type { Segment } from './segment.ts'

const paramsTaken = ({ takes = [] }: SegmentAgentStep, params: PromptParams): PromptParams =>
  Object.fromEntries(Object.entries(params).filter(([name]) => takes.includes(name)))

export function promptOfCall(step: SegmentAgentStep, params: PromptParams = {}): Prompt | PromptRecord {
  const { prompt } = step
  const taken = paramsTaken(step, params)
  if (Object.keys(taken).length === 0) {
    return prompt
  }
  if (isLivePrompt(prompt)) {
    return prompt.with(taken)
  }
  return 'params' in prompt ? { params: { ...Object(prompt.params), ...taken } } : prompt
}

function refusalOf(step: SegmentAgentStep, params: PromptParams | undefined): string | undefined {
  try {
    promptOfCall(step, params)
    return undefined
  } catch (error) {
    return thrownMessage(error)
  }
}

export const callParamProblems = (segment: Segment, params: PromptParams | undefined): string[] =>
  Object.entries(segment.steps).flatMap(([name, step]) => {
    const refusal = isAgent(step) ? refusalOf(step, params) : undefined
    return refusal === undefined ? [] : [`the prompt of "${name}" refuses the params of the call: ${refusal}`]
  })
