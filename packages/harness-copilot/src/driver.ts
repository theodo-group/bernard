import { answerSchema, checkAnswer, type Handoffs, stepInstructions } from '@bernard/contracts/answer'
import { type EnvOf, type EnvSpec, variablesOf } from '@bernard/contracts/env'
import { toJsonSchema } from '@bernard/contracts/handoff'
import type { ModelTier } from '@bernard/contracts/step'
import { type HarnessDriver, stepModel } from '@bernard/orchestrator/ports'
import { requestJson, type SkillRequest, type StepAnswer } from '@bernard/orchestrator/step/step'
import { describeLine, parseEvent } from './session-log.ts'

/** The variables a Copilot session takes its token from, in the order Copilot reads them. */
export const COPILOT_ENV = {
  copilotToken: { name: 'COPILOT_GITHUB_TOKEN', secret: true },
  ghToken: { name: 'GH_TOKEN', secret: true },
  githubToken: { name: 'GITHUB_TOKEN', secret: true },
} as const satisfies EnvSpec

export type CopilotEnv = EnvOf<typeof COPILOT_ENV>

/**
 * Runs one step as a top-level `copilot -p` session (ADR-0005). Copilot has no structured output and does not expand
 * a skill's slash command in prompt mode: the prompt names the skill's file, carries the request and the answer's
 * contract, and the answer is the JSON of the session's last message, checked against the skill's schema (ADR-0025).
 */
export function copilotDriver(options: {
  model?: string
  models: Partial<Record<ModelTier, string>>
  /** The sessions' credentials. */
  env: CopilotEnv
  /** The overlay's handoffs, which the steps' schemas are built from. */
  handoffs: Handoffs
  skillsDir: string
}): HarnessDriver {
  const model = (request: SkillRequest) => stepModel(request, { override: options.model, models: options.models })
  return {
    model,
    effort: () => undefined,
    command: (request) => [
      'copilot',
      '-p',
      prompt(request, options),
      '--output-format',
      'json',
      // Headless: every tool allowed, the project's skills and agents loaded, nobody to ask.
      '--allow-all',
      '--trust-folder',
      '--no-ask-user',
      '--no-auto-update',
      ...modelFlag(model(request)),
    ],
    environment: () => {
      const [credential] = Object.entries(variablesOf(COPILOT_ENV, options.env))
      if (credential === undefined) {
        const { copilotToken, ghToken, githubToken } = COPILOT_ENV
        throw new Error(`set ${copilotToken.name}, ${ghToken.name} or ${githubToken.name} for the sessions`)
      }
      const [name, token] = credential
      return { [name]: token }
    },
    answer: (request, output): StepAnswer => {
      const events = output.split('\n').flatMap((line) => {
        const event = parseEvent(line)
        return event === undefined ? [] : [event]
      })
      const result = events.findLast((event) => event.type === 'result')
      if (result === undefined) {
        throw new Error('the session ended without a result')
      }
      if (result.exitCode !== 0) {
        throw new Error(`the session failed with exit code ${result.exitCode ?? 'unknown'}`)
      }
      // The session's own messages: a subagent's carry the tool call that started it.
      const last = events.findLast(
        (event) =>
          event.type === 'assistant.message' && !event.data?.parentToolCallId && Boolean(event.data?.content?.trim()),
      )
      if (last === undefined) {
        throw new Error('the session ended without a message')
      }
      const json = lastJson(last.data?.content ?? '')
      if (json === undefined) {
        throw new Error("the session's last message holds no JSON answer")
      }
      return checkAnswer({ handoff: request.handoff, overlay: options.handoffs }, json)
    },
    readable: describeLine,
  }
}

/** The JSON of a message: its last ```json block. */
function lastJson(message: string): unknown {
  const block = [...message.matchAll(/```json\s*\n([\s\S]*?)\n\s*```/g)].at(-1)?.[1]
  if (block === undefined) {
    return undefined
  }
  try {
    return JSON.parse(block)
  } catch {
    return undefined
  }
}

function prompt(request: SkillRequest, { handoffs, skillsDir }: { handoffs: Handoffs; skillsDir: string }): string {
  return `${stepInstructions({
    request: requestJson(request),
    task: `Run the skill \`${request.skill}\`: read \`${skillsDir}/${request.skill}/SKILL.md\` and follow it, as if the orchestrator had invoked it with this request:`,
    harness:
      "When a skill asks you to launch subagents, use the `task` tool with the agent's name as its `agent_type`, in sync mode: the step ends with your answer, so every subagent must be done before it.",
    answer: 'Your answer is your last message: one JSON object, in a ```json block, and nothing after it.',
  })}

The answer matches this JSON Schema exactly, or the step crashes:

\`\`\`json
${JSON.stringify(toJsonSchema(answerSchema(request.handoff, handoffs)))}
\`\`\``
}

const modelFlag = (model: string | undefined) => (model ? ['--model', model] : [])
