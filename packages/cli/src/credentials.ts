import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { FactoryConfig } from '@bernard/contracts/config'
import { readEnv, variablesOf } from '@bernard/contracts/env'
import { parseJson } from '@bernard/contracts/json'
import { CLAUDE_CODE_ENV, type ClaudeCodeEnv } from '@bernard/harness-claude-code/driver'
import { COPILOT_ENV, type CopilotEnv } from '@bernard/harness-copilot/driver'
import { z } from 'zod'
import { ConfigError } from './config.ts'
import { exec } from './process.ts'

export class CredentialsError extends ConfigError {}

export interface CredentialsSetup {
  /** Asks at the terminal, keeping a paste that holds line breaks whole. Undefined without a TTY: the check never prompts then. */
  prompt?: ((question: string) => Promise<string>) | undefined
  /** The environment of the process that runs the factory: the credentials come from it, and the probe runs in it. */
  env: Record<string, string | undefined>
  say: (line: string) => void
  checked: boolean
}

export async function harnessCredentials(
  harness: Exclude<FactoryConfig['harness'], 'pi'>,
  setup: CredentialsSetup,
): Promise<Record<string, string>> {
  return harness === 'copilot'
    ? variablesOf(COPILOT_ENV, await copilotCredentials(setup))
    : variablesOf(CLAUDE_CODE_ENV, await claudeCodeCredentials(setup))
}

/**
 * The Copilot sessions' token. A missing one comes from the `gh` CLI, through `gh auth login` at a terminal; the run
 * is refused otherwise.
 */
export async function copilotCredentials(setup: CredentialsSetup): Promise<CopilotEnv> {
  const env = readEnv(COPILOT_ENV, setup.env)
  if (env.copilotToken || env.ghToken || env.githubToken) {
    return env
  }
  return { ghToken: await githubToken({ interactive: setup.prompt !== undefined, say: setup.say }) }
}

/**
 * The Claude Code sessions' one credential: the OAuth token when it is set, else the token saved by an earlier
 * login, else the API key. A one-turn session tries it first: a rejected or missing one goes through
 * `claude setup-token` at a terminal, whose token can be saved for the next runs; the run is refused otherwise.
 */
export async function claudeCodeCredentials(setup: CredentialsSetup): Promise<ClaudeCodeEnv> {
  const { oauthToken, apiKey } = CLAUDE_CODE_ENV
  const env = readEnv(CLAUDE_CODE_ENV, setup.env)
  const file = savedTokenFile(setup.env)
  const saved = env.oauthToken ? undefined : savedToken(file)
  const current = env.oauthToken
    ? { name: oauthToken.name, credential: { oauthToken: env.oauthToken } }
    : saved !== undefined
      ? { name: `the token saved in ${file}`, credential: { oauthToken: saved } }
      : env.apiKey
        ? { name: apiKey.name, credential: { apiKey: env.apiKey } }
        : undefined
  if (current !== undefined) {
    const used = await useCurrent(setup, { current, unused: saved !== undefined && Boolean(env.apiKey) })
    if (used !== undefined) {
      return used
    }
  }
  const fresh = { oauthToken: await claudeToken(setup) }
  const rejection = await rejected(setup.env, fresh)
  if (rejection !== undefined) {
    throw new ConfigError(`the pasted token is rejected (${rejection})`)
  }
  await offerToSave(setup, { file, token: fresh.oauthToken, exported: env.oauthToken ? oauthToken.name : undefined })
  return fresh
}

async function useCurrent(
  setup: CredentialsSetup,
  { current, unused }: { current: { name: string; credential: ClaudeCodeEnv }; unused: boolean },
): Promise<ClaudeCodeEnv | undefined> {
  const { oauthToken, apiKey } = CLAUDE_CODE_ENV
  const { name, credential } = current
  if (setup.checked) {
    return credential
  }
  const rejection = await rejected(setup.env, credential)
  if (rejection === undefined) {
    setup.say(`Claude Code sessions use ${name}${unused ? `; ${apiKey.name} is set too and not used` : ''}`)
    return credential
  }
  if (setup.prompt === undefined) {
    throw new CredentialsError(
      `${name} is rejected (${rejection}): set a valid ${oauthToken.name} (\`claude setup-token\`) or ${apiKey.name}`,
    )
  }
  setup.say(`${name} is rejected (${rejection})`)
  return undefined
}

function savedTokenFile(env: Record<string, string | undefined>): string {
  return join(env.HOME ?? homedir(), '.config', 'bernard', 'claude-oauth-token')
}

function savedToken(file: string): string | undefined {
  if (!existsSync(file)) {
    return undefined
  }
  if ((statSync(file).mode & 0o077) !== 0) {
    throw new ConfigError(`${file} holds a token others can read: run \`chmod 600 ${file}\``)
  }
  return readFileSync(file, 'utf8').trim() || undefined
}

async function offerToSave(
  { prompt, say }: CredentialsSetup,
  { file, token, exported }: { file: string; token: string; exported: string | undefined },
): Promise<void> {
  if (
    prompt === undefined ||
    !/^(y|yes)?$/i.test((await prompt(`Save it to ${file} for the next runs? [Y/n] `)).trim())
  ) {
    return
  }
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const written = `${file}.${process.pid}`
  writeFileSync(written, `${token}\n`, { mode: 0o600, flag: 'wx' })
  renameSync(written, file)
  say(`saved to ${file}`)
  if (exported !== undefined) {
    say(`${exported} still comes first: unset it in your shell`)
  }
}

/**
 * Why the API rejects the credential, tried in the machine's environment without the other one, or undefined when it
 * does not. A probe that cannot tell, such as without a local `claude`, lets the run go on: its sessions report the
 * credential themselves.
 */
async function rejected(
  machine: Record<string, string | undefined>,
  credential: ClaudeCodeEnv,
): Promise<string | undefined> {
  const credentials = new Set<string>(Object.values(CLAUDE_CODE_ENV).map(({ name }) => name))
  const env = {
    ...Object.fromEntries(Object.entries(machine).filter(([name]) => !credentials.has(name))),
    ...variablesOf(CLAUDE_CODE_ENV, credential),
  }
  const probe = await exec('claude', {
    args: ['-p', 'ok', '--model', 'haiku', '--max-turns', '1', '--output-format', 'json'],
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
    if (result.api_error_status === 401 || result.api_error_status === 403) {
      return `${result.api_error_status}: ${result.result ?? 'no message'}`
    }
  } catch {}
  return undefined
}

/** The `gh` CLI's token, after `gh auth login` when it has none and a terminal is there to log in. */
export async function githubToken({
  interactive,
  say,
  hostname,
}: {
  interactive: boolean
  say: (line: string) => void
  hostname?: string
}): Promise<string> {
  const host = hostname === undefined ? [] : ['--hostname', hostname]
  const current = await exec('gh', { args: ['auth', 'token', ...host] }).catch(() => undefined)
  if (current?.code === 0 && current.stdout.trim()) {
    return current.stdout.trim()
  }
  if (!interactive) {
    throw new CredentialsError(
      `no GitHub token: set ${COPILOT_ENV.ghToken.name} in the working copy's environment, forward it with \`--forward ${COPILOT_ENV.ghToken.name}\`, or run \`gh auth login\``,
    )
  }
  say('no GitHub token: starting `gh auth login`')
  const login = await exec('gh', { args: ['auth', 'login', ...host], inherit: true })
  const token = login.code === 0 ? (await exec('gh', { args: ['auth', 'token', ...host] })).stdout.trim() : ''
  if (!token) {
    throw new ConfigError('`gh auth login` failed')
  }
  return token
}

async function claudeToken({ prompt, env, say }: CredentialsSetup): Promise<string> {
  if (prompt === undefined) {
    const { oauthToken, apiKey } = CLAUDE_CODE_ENV
    throw new CredentialsError(
      `no Claude Code token: set ${oauthToken.name} (\`claude setup-token\`) or ${apiKey.name} in the working copy's environment, or forward it with \`--forward <NAME>\``,
    )
  }
  say('no Claude Code token: starting `claude setup-token`')
  if ((await exec('claude', { args: ['setup-token'], env, inherit: true })).code !== 0) {
    throw new ConfigError('`claude setup-token` failed')
  }
  const token = (await prompt('Paste the token it printed: ')).replace(/\s+/g, '')
  if (!token) {
    throw new ConfigError('no Claude Code token given')
  }
  if (!/^sk-ant-[\w-]+$/.test(token)) {
    throw new ConfigError(
      'the pasted text is not a Claude Code token: one starts with sk-ant- and holds only letters, digits, _ and -',
    )
  }
  return token
}
