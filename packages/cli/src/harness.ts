import type { FactoryConfig, HarnessName } from '@bernard/contracts/config'
import { readEnv, type Secret, secretsOf } from '@bernard/contracts/env'
import { CLAUDE_CODE_ENV, claudeCodeDriver } from '@bernard/harness-claude-code/driver'
import { claudeCodeEfforts, claudeCodeModels } from '@bernard/harness-claude-code/models'
import { COPILOT_ENV, copilotDriver } from '@bernard/harness-copilot/driver'
import { copilotModels } from '@bernard/harness-copilot/models'
import type { HarnessDriver, Launch } from '@bernard/orchestrator/ports'
import type { SkillRequest } from '@bernard/orchestrator/step/step'
import { claudeCodeCredentials, copilotCredentials } from './credentials.ts'
import type { SessionOptions } from './session.ts'
import { TARGETS } from './targets.ts'

// Warning: a run session in a Coder workspace loads the config of the workspace's checkout, which has no local file.
export function runSessionHarness(config: FactoryConfig): HarnessName {
  return config.adapters.runner?.type === 'coder' ? config.teamHarness : config.harness
}

/** The harness's driver, with the credentials it got, and their secrets. */
export async function harnessOf(
  config: FactoryConfig,
  { options, log: say }: { options: SessionOptions; log: (line: string) => void },
): Promise<{ driver: HarnessDriver; secrets: Secret[]; launchOf: (request: SkillRequest) => Launch }> {
  const setup = { prompt: options.prompt, env: options.env, say, checked: options.checked ?? false }
  const driverOptions = { handoffs: config.handoffs, ...(options.model && { model: options.model }) }
  if (config.harness === 'copilot') {
    const env = await copilotCredentials(setup)
    return {
      driver: copilotDriver({
        env,
        models: copilotModels(config),
        ...driverOptions,
      }),
      secrets: secretsOf(COPILOT_ENV, env),
      launchOf: copilotLaunch(TARGETS[config.teamHarness].context.skillsDir),
    }
  }
  const env = await claudeCodeCredentials(setup)
  return {
    driver: claudeCodeDriver({
      env,
      models: claudeCodeModels(config),
      efforts: claudeCodeEfforts(config),
      trusted: config.claudeCode.trusted,
      ...driverOptions,
    }),
    secrets: secretsOf(CLAUDE_CODE_ENV, env),
    launchOf: (request) => ({ prompt: `/${request.skill}`, subagents: [] }),
  }
}

// TODO: resolve the step's prompt and subagents from the config, in place of the skill rendered for the harness.
const copilotLaunch =
  (skillsDir: string) =>
  (request: SkillRequest): Launch => ({
    prompt: `Run the skill \`${request.skill}\`: read \`${skillsDir}/${request.skill}/SKILL.md\` and follow it.`,
    subagents: [],
  })

export const launchless = (): Launch => {
  throw new Error('this command starts no session')
}

/** The driver of a command that starts no session, so that it asks for no credentials. */
export const sessionless: HarnessDriver = {
  command: () => {
    throw new Error('this command starts no session')
  },
  model: () => undefined,
  effort: () => undefined,
  environment: () => ({}),
  answer: () => {
    throw new Error('this command starts no session')
  },
  readable: () => ({}),
}

/** The values of every secret variable the factory reads, whichever harness and adapters the project uses. */
export function factorySecrets(options: SessionOptions): Secret[] {
  return [CLAUDE_CODE_ENV, COPILOT_ENV, ...options.adapterEnvs].flatMap((spec) =>
    secretsOf(spec, readEnv(spec, options.env)),
  )
}
