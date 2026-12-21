import { answerSchema, checkAnswer, type Handoffs, stepInstructions } from '@bernard/contracts/answer'
import { type EnvOf, type EnvSpec, variablesOf } from '@bernard/contracts/env'
import { toJsonSchema } from '@bernard/contracts/handoff'
import type { Effort, ModelTier } from '@bernard/contracts/step'
import { type HarnessDriver, stepEffort, stepModel } from '@bernard/orchestrator/ports'
import { requestJson, type SkillRequest, type StepAnswer } from '@bernard/orchestrator/step/step'
import { z } from 'zod'
import { checkPermissionMode, deniedActions, permissionFlags } from './permissions.ts'
import { describeLine } from './session-log.ts'

/** The last line of a `stream-json` session. */
const ResultLineSchema = z.looseObject({
  type: z.literal('result'),
  is_error: z.boolean().optional(),
  result: z.string().optional(),
  structured_output: z.unknown().optional(),
  permission_denials: z.unknown().optional(),
})

/** The variables a Claude Code session takes its credential from. */
export const CLAUDE_CODE_ENV = {
  oauthToken: { name: 'CLAUDE_CODE_OAUTH_TOKEN', secret: true },
  apiKey: { name: 'ANTHROPIC_API_KEY', secret: true },
} as const satisfies EnvSpec

export type ClaudeCodeEnv = EnvOf<typeof CLAUDE_CODE_ENV>

/**
 * Runs one step as a top-level `claude -p` session (ADR-0005): the step's skill as the prompt, the request
 * and the answer's contract in the system prompt, and the answer as structured output, constrained by the
 * skill's schema (ADR-0025).
 */
export function claudeCodeDriver(options: {
  model?: string
  models: Partial<Record<ModelTier, string>>
  efforts?: Partial<Record<ModelTier, Effort>>
  /** The sessions' credentials. */
  env: ClaudeCodeEnv
  /** The overlay's handoffs, which the steps' schemas are built from. */
  handoffs: Handoffs
  trusted?: string[]
}): HarnessDriver {
  const model = (request: SkillRequest) => stepModel(request, { override: options.model, models: options.models })
  const effort = (request: SkillRequest) => stepEffort(request, options.efforts ?? {})
  return {
    model,
    effort,
    command: (request) => [
      'claude',
      '-p',
      `/${request.skill}`,
      '--output-format',
      'stream-json',
      '--verbose',
      '--json-schema',
      JSON.stringify(toJsonSchema(answerSchema(request.handoff, options.handoffs))),
      '--append-system-prompt',
      stepInstructions({
        request: requestJson(request),
        task: 'The orchestrator invoked the skill in the prompt with this request:',
        answer: 'Your final answer, as structured output,',
      }),
      ...permissionFlags({ trusted: options.trusted ?? [] }),
      ...modelFlag(model(request)),
      ...effortFlag(effort(request)),
    ],
    environment: () => {
      const credentials = variablesOf(CLAUDE_CODE_ENV, options.env)
      if (Object.keys(credentials).length === 0) {
        const { oauthToken, apiKey } = CLAUDE_CODE_ENV
        throw new Error(`set ${oauthToken.name} or ${apiKey.name} for the sessions`)
      }
      // A step ends with its answer, so its subagents finish inside its turn. In `-p`, Claude Code runs them in
      // the background by default: the session would answer before its reviewers, then answer again.
      return { ...credentials, CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1' }
    },
    answer: (request, output): StepAnswer => {
      const lines = output.trimEnd().split('\n').map(parseJson)
      checkPermissionMode(lines)
      const result = lines
        .toReversed()
        .map((line) => ResultLineSchema.safeParse(line))
        .find((line) => line.success)?.data
      if (result === undefined) {
        throw new Error('the session ended without a result')
      }
      if (result.is_error) {
        throw new Error(
          `the session failed: ${result.result ?? 'no message'}${deniedActions(result.permission_denials)}`,
        )
      }
      if (result.structured_output === undefined) {
        throw new Error(`the session gave no answer${deniedActions(result.permission_denials)}`)
      }
      return checkAnswer({ handoff: request.handoff, overlay: options.handoffs }, result.structured_output)
    },
    readable: describeLine,
  }
}

function parseJson(line: string): unknown {
  try {
    return JSON.parse(line)
  } catch {
    return undefined
  }
}

const modelFlag = (model: string | undefined) => (model ? ['--model', model] : [])

const effortFlag = (effort: Effort | undefined) => (effort ? ['--effort', effort] : [])
