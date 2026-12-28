import { parseJson } from '@bernard/contracts/json'
import {
  CLAUDE_CODE_ENV,
  type ClaudeCodeEnv,
  claudeCodeVariables,
  VERTEX_REGION_PREFIX,
} from '@bernard/harness-claude-code/driver'
import { z } from 'zod'
import { exec } from '#cli/processes/process.ts'

/** The API's refusal of a one-turn session on a model. */
export interface ProbeRefusal {
  model: string
  status: number
  message: string
}

/**
 * How the API refuses a one-turn session on the model with the credential, tried in the machine's environment without
 * the other credentials, or undefined when it does not. A probe that cannot tell, such as without a local `claude`,
 * gives undefined too: the sessions report the credential themselves.
 */
export async function probeClaude(
  machine: Record<string, string | undefined>,
  { credential, model }: { credential: ClaudeCodeEnv; model: string },
): Promise<ProbeRefusal | undefined> {
  const declared = new Set<string>(Object.values(CLAUDE_CODE_ENV).map(({ name }) => name))
  const env = {
    ...Object.fromEntries(
      Object.entries(machine).filter(([name]) => !declared.has(name) && !name.startsWith(VERTEX_REGION_PREFIX)),
    ),
    ...claudeCodeVariables(credential),
  }
  const probe = await exec('claude', {
    args: ['-p', 'ok', '--model', model, '--max-turns', '1', '--output-format', 'json'],
    env,
    timeout: 60_000,
  }).catch(() => undefined)
  if (probe === undefined) {
    return undefined
  }
  try {
    const result = parseJson(z.object({ api_error_status: z.number().nullish(), result: z.string().nullish() }), {
      text: probe.stdout,
      file: 'the answer of claude -p',
    })
    if (typeof result.api_error_status === 'number') {
      return { model, status: result.api_error_status, message: result.result ?? 'no message' }
    }
  } catch {}
  return undefined
}
