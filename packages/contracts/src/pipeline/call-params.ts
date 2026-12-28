import { z } from 'zod'
import {
  isLivePrompt,
  type Prompt,
  type PromptParams,
  type PromptRecord,
  PromptRecordSchema,
} from '#contracts/prompt/prompt.ts'
import { isAgent, type SegmentAgentStep } from '#contracts/step/step.ts'
import type { Segment } from './segment.ts'

const taken = (step: SegmentAgentStep, params: PromptParams): PromptParams =>
  Object.fromEntries((step.takes ?? []).flatMap((name) => (Object.hasOwn(params, name) ? [[name, params[name]]] : [])))

export function promptOfCall(step: SegmentAgentStep, params: PromptParams = {}): Prompt | PromptRecord {
  const { prompt } = step
  const passed = taken(step, params)
  if (Object.keys(passed).length === 0) {
    return prompt
  }
  if (isLivePrompt(prompt)) {
    return prompt.with(passed)
  }
  return PromptRecordSchema.parse('params' in prompt ? { params: { ...Object(prompt.params), ...passed } } : prompt)
}

export function callParamProblems(
  { name: segmentName, segment }: { name: string; segment: Segment },
  params: PromptParams = {},
): string[] {
  const agents = Object.entries(segment.steps).flatMap(([name, step]) => (isAgent(step) ? [{ name, step }] : []))
  const unknown = Object.keys(params)
    .filter((param) => !agents.some(({ step }) => step.takes?.includes(param)))
    .map((param) => `no step of segment "${segmentName}" takes the param "${param}"`)
  const refused = agents.flatMap(({ name, step }) => {
    try {
      promptOfCall(step, params)
      return []
    } catch (error) {
      return [`the prompt of "${name}" refuses the params of the call: ${messageOf(error)}`]
    }
  })
  return [...unknown, ...refused]
}

const messageOf = (error: unknown) => {
  if (error instanceof z.ZodError) {
    return error.issues.map(({ message }) => message).join('; ')
  }
  return error instanceof Error ? error.message : String(error)
}
