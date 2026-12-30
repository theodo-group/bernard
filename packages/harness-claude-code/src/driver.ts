import { type EnvOf, type EnvSpec, variablesOf } from '@bernard/contracts/env'
import { toJsonSchema } from '@bernard/contracts/handoffs/handoff'
import { answerSchema, checkAnswer, type Handoffs, stepInstructions } from '@bernard/contracts/step/answer'
import type { Effort, ModelTier } from '@bernard/contracts/step/step'
import { type HarnessDriver, type Launch, stepEffort, stepModel } from '@bernard/orchestrator/ports'
import { type AgentRequest, requestJson, type StepAnswer } from '@bernard/orchestrator/step/step'
import { z } from 'zod'
import { checkPermissionMode, deniedActions, permissionFlags } from './permissions.ts'
import { describeLine } from './session-log.ts'
import { claudeCodeTools } from './tools.ts'

/** The last line of a `stream-json` session. */
const ResultLineSchema = z.looseObject({
  type: z.literal('result'),
  is_error: z.boolean().optional(),
  result: z.string().optional(),
  structured_output: z.unknown().optional(),
  permission_denials: z.unknown().optional(),
})

/** The variables a Claude Code session takes its credential from: a token, an API key, or Google Vertex AI. */
export const CLAUDE_CODE_ENV = {
  oauthToken: { name: 'CLAUDE_CODE_OAUTH_TOKEN', secret: true },
  apiKey: { name: 'ANTHROPIC_API_KEY', secret: true },
  useVertex: { name: 'CLAUDE_CODE_USE_VERTEX', secret: false },
  vertexProject: { name: 'ANTHROPIC_VERTEX_PROJECT_ID', secret: false },
  region: { name: 'CLOUD_ML_REGION', secret: false },
  vertexBaseUrl: { name: 'ANTHROPIC_VERTEX_BASE_URL', secret: false },
  googleCredentials: { name: 'GOOGLE_APPLICATION_CREDENTIALS', secret: false },
  opusModel: { name: 'ANTHROPIC_DEFAULT_OPUS_MODEL', secret: false },
  sonnetModel: { name: 'ANTHROPIC_DEFAULT_SONNET_MODEL', secret: false },
  haikuModel: { name: 'ANTHROPIC_DEFAULT_HAIKU_MODEL', secret: false },
  autoModeModel: { name: 'CLAUDE_CODE_AUTO_MODE_MODEL', secret: false },
} as const satisfies EnvSpec

/** The prefix of the variables that pin one model to its own Vertex region, which `EnvSpec` cannot declare. */
export const VERTEX_REGION_PREFIX = 'VERTEX_REGION_'

export type ClaudeCodeEnv = EnvOf<typeof CLAUDE_CODE_ENV> & { readonly regions?: Record<string, string> }

/** Every variable of the source that pins a model's Vertex region and holds a value. */
export function vertexRegions(source: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(source).flatMap(([name, value]) =>
      name.startsWith(VERTEX_REGION_PREFIX) && value ? [[name, value]] : [],
    ),
  )
}

/** The variables of the sessions' credential, the Vertex regions included. */
export function claudeCodeVariables(env: ClaudeCodeEnv): Record<string, string> {
  return { ...variablesOf(CLAUDE_CODE_ENV, env), ...env.regions }
}

/**
 * Runs one step as a top-level `claude -p` session (ADR-0005): the step's prompt as the prompt, its subagents as
 * the session's agents, the request and the answer's contract in the system prompt, and the answer as structured
 * output, constrained by the step's schema (IDR handoffs-and-review).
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
  const model = (request: AgentRequest) => stepModel(request, { override: options.model, models: options.models })
  const effort = (request: AgentRequest) => stepEffort(request, options.efforts ?? {})
  const agents = (launch: Launch) => agentsJson(launch, { models: options.models, efforts: options.efforts ?? {} })
  return {
    model,
    effort,
    command: (request, { launch, folder }) => [
      'claude',
      '-p',
      '--output-format',
      'stream-json',
      '--verbose',
      '--json-schema',
      JSON.stringify(toJsonSchema(answerSchema(request.handoff, options.handoffs))),
      '--append-system-prompt',
      stepInstructions({
        request: requestJson(request),
        task: 'The orchestrator runs the step in the prompt with this request:',
        answer: 'Your final answer, as structured output,',
        decisionThreshold: launch.decisionThreshold,
      }),
      ...permissionFlags({ trusted: options.trusted ?? [] }),
      ...modelFlag(model(request)),
      ...effortFlag(effort(request)),
      ...agentsFlag(agents(launch), folder),
      // Warning: a prompt that starts with a dash would read as a flag without the `--` before it.
      '--',
      launch.prompt,
    ],
    files: (launch) => {
      const json = agents(launch)
      return json !== undefined && json.length > MAX_INLINE_AGENTS ? { [AGENTS_FILE]: json } : {}
    },
    environment: () => {
      if (!options.env.oauthToken && !options.env.apiKey && options.env.useVertex !== '1') {
        const { oauthToken, apiKey, useVertex } = CLAUDE_CODE_ENV
        throw new Error(`set ${oauthToken.name}, ${apiKey.name} or ${useVertex.name} for the sessions`)
      }
      const credentials = claudeCodeVariables(options.env)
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

// Warning: one argument of a command holds at most 128 KiB: past this length, the agents go in a file.
const MAX_INLINE_AGENTS = 64 * 1024

const AGENTS_FILE = 'agents.json'

function agentsJson(
  launch: Launch,
  { models, efforts }: { models: Partial<Record<ModelTier, string>>; efforts: Partial<Record<ModelTier, Effort>> },
): string | undefined {
  if (launch.subagents.length === 0) {
    return undefined
  }
  return JSON.stringify(
    Object.fromEntries(
      launch.subagents.map((agent) => {
        const model = agent.model === undefined ? undefined : models[agent.model]
        const effort = agent.model === undefined ? undefined : efforts[agent.model]
        return [
          agent.name,
          {
            description: agent.description,
            prompt: agent.prompt,
            ...(agent.tools !== undefined && { tools: claudeCodeTools(agent.tools) }),
            ...(model !== undefined && { model }),
            ...(effort !== undefined && { effort }),
          },
        ]
      }),
    ),
  )
}

function agentsFlag(json: string | undefined, folder: string): string[] {
  if (json === undefined) {
    return []
  }
  return ['--agents', json.length > MAX_INLINE_AGENTS ? `${folder}/${AGENTS_FILE}` : json]
}

const modelFlag = (model: string | undefined) => (model ? ['--model', model] : [])

const effortFlag = (effort: Effort | undefined) => (effort ? ['--effort', effort] : [])
