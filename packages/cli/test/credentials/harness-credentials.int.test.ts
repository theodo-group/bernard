import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { signInToken } from '#cli/adapters/github/token.ts'
import {
  CredentialsError,
  type CredentialsSetup,
  claudeCodeCredentials,
  copilotCredentials,
  harnessCredentials,
} from '#cli/credentials/credentials.ts'
import { testEnv } from '#cli-test/helpers/machine/test-env.ts'

// A fake `gh` and `claude` on PATH: they log their calls, and `gh` serves a token once logged in. A probe of `claude`
// logs its model and the credentials it sees, answers `answers/<model>` when it exists, and, while `slow` exists,
// waits until three probes started, then logs how many did.
const FAKE_GH = `#!/bin/sh
echo "gh $*" >> "$FAKE_DIR/calls"
case "$2" in
  token) [ -e "$FAKE_DIR/gh-logged-in" ] && echo gho_token || exit 1 ;;
  login) touch "$FAKE_DIR/gh-logged-in" ;;
esac
`
const FAKE_CLAUDE = `#!/bin/sh
echo "claude $1" >> "$FAKE_DIR/calls"
if [ "$1" = -p ]; then
  mkdir -p "$FAKE_DIR/started" && touch "$FAKE_DIR/started/$4"
  echo "$4 vertex=\${CLAUDE_CODE_USE_VERTEX:-} project=\${ANTHROPIC_VERTEX_PROJECT_ID:-} region=\${VERTEX_REGION_CLAUDE_HAIKU_4_5:-} token=\${CLAUDE_CODE_OAUTH_TOKEN:-} key=\${ANTHROPIC_API_KEY:-}" >> "$FAKE_DIR/probes"
  if [ -e "$FAKE_DIR/slow" ]; then
    while [ -e "$FAKE_DIR/slow" ] && [ "$(ls "$FAKE_DIR/started" | wc -l)" -lt 3 ]; do sleep 0.1; done
    echo "$4 $(ls "$FAKE_DIR/started" | wc -l | tr -d ' ')" >> "$FAKE_DIR/overlaps"
  fi
  if [ -e "$FAKE_DIR/answers/$4" ]; then cat "$FAKE_DIR/answers/$4"; exit 0; fi
  case "\${ANTHROPIC_API_KEY:-\${CLAUDE_CODE_OAUTH_TOKEN:-}}" in
    *bad) echo '{"type":"result","is_error":true,"api_error_status":401,"result":"Invalid API key"}' ;;
  esac
fi
`

let dir: string

beforeEach(() => {
  dir = tempFolder('factory-credentials-')
  mkdirSync(join(dir, 'bin'))
  for (const [name, script] of [
    ['gh', FAKE_GH],
    ['claude', FAKE_CLAUDE],
  ] as const) {
    writeFileSync(join(dir, 'bin', name), script)
    chmodSync(join(dir, 'bin', name), 0o755)
  }
  vi.stubEnv('PATH', testEnv({ fakes: [join(dir, 'bin')] }).PATH)
  vi.stubEnv('FAKE_DIR', dir)
})

afterEach(() => {
  vi.unstubAllEnvs()
})

const lines = (file: string) =>
  existsSync(join(dir, file)) ? readFileSync(join(dir, file), 'utf8').trim().split('\n').toSorted() : []
const calls = () => (existsSync(join(dir, 'calls')) ? readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n') : [])
const probedModels = () => lines('probes').map((line) => line.split(' ')[0])
const answer = (model: string, { status, message }: { status: number; message: string }) => {
  mkdirSync(join(dir, 'answers'), { recursive: true })
  writeFileSync(
    join(dir, 'answers', model),
    JSON.stringify({ type: 'result', is_error: true, api_error_status: status, result: message }),
  )
}
// The variables the fakes need, which the probe's environment carries over.
const shell = () => ({ ...testEnv({ fakes: [join(dir, 'bin')] }), FAKE_DIR: dir, HOME: dir })
const saved = () => join(dir, '.config', 'bernard', 'claude-oauth-token')
const answers = (...lines: string[]) => vi.fn(async () => lines.shift() ?? '')
const save = (token: string, mode = 0o600) => {
  mkdirSync(join(dir, '.config', 'bernard'), { recursive: true })
  writeFileSync(saved(), `${token}\n`, { mode })
  chmodSync(saved(), mode)
}
const setup = (overrides: Partial<CredentialsSetup> = {}): CredentialsSetup => ({
  env: shell(),
  checked: false,
  say: () => {},
  ...overrides,
})

describe('the secrets a Copilot run signs in with', () => {
  it('keeps the tokens already set', async () => {
    expect(await copilotCredentials(setup({ env: { GH_TOKEN: 'gh', GITHUB_TOKEN: 'github' } }))).toEqual({
      ghToken: 'gh',
      githubToken: 'github',
    })
    expect(calls()).toEqual([])
  })

  it('takes the GitHub token of a logged-in gh', async () => {
    writeFileSync(join(dir, 'gh-logged-in'), '')
    expect(await copilotCredentials(setup())).toEqual({ ghToken: 'gho_token' })
    expect(calls()).toEqual(['gh auth token'])
  })

  it.each([
    [undefined, 'github.com'],
    ['https://api.github.com', 'github.com'],
    ['https://ghe.corp.example/api/v3', 'ghe.corp.example'],
  ])('signs the GitHub tracker in with the gh token of the host of GITHUB_API_URL %s', async (apiUrl, host) => {
    writeFileSync(join(dir, 'gh-logged-in'), '')
    const env: Record<string, string | undefined> = { GITHUB_API_URL: apiUrl }
    expect(await signInToken(env)).toBe('gho_token')
    expect(calls()).toEqual([`gh auth token --hostname ${host}`])
  })

  it('signs the GitHub tracker in with GH_TOKEN before the token of gh', async () => {
    writeFileSync(join(dir, 'gh-logged-in'), '')
    expect(await signInToken({ GH_TOKEN: 'exported' })).toBe('exported')
    expect(calls()).toEqual([])
  })

  it('leaves GH_TOKEN unset, for gh to read a login renewed during the run', async () => {
    writeFileSync(join(dir, 'gh-logged-in'), '')
    const env: Record<string, string | undefined> = {}
    await signInToken(env)
    expect(env).toEqual({})
  })

  it('does not sign the GitHub tracker in when GITHUB_API_URL is not a URL', async () => {
    writeFileSync(join(dir, 'gh-logged-in'), '')
    const env: Record<string, string | undefined> = { GITHUB_API_URL: 'not a url' }
    expect(await signInToken(env)).toBeUndefined()
    expect(calls()).toEqual([])
  })

  it('starts gh auth login at a terminal', async () => {
    expect(await copilotCredentials(setup({ prompt: async () => '' }))).toEqual({ ghToken: 'gho_token' })
    expect(calls()).toContain('gh auth login')
  })

  it('refuses without a terminal, naming what to set', async () => {
    await expect(copilotCredentials(setup())).rejects.toThrow(/GH_TOKEN/)
  })

  it('refuses when gh auth login fails', async () => {
    writeFileSync(join(dir, 'bin', 'gh'), '#!/bin/sh\necho "gh $*" >> "$FAKE_DIR/calls"\nexit 1\n')
    await expect(copilotCredentials(setup({ prompt: async () => '' }))).rejects.toThrow('`gh auth login` failed')
    expect(calls()).toEqual(['gh auth token', 'gh auth login'])
  })

  it('refuses when gh is not installed', async () => {
    rmSync(join(dir, 'bin', 'gh'))
    vi.stubEnv('PATH', join(dir, 'bin'))
    await expect(copilotCredentials(setup())).rejects.toThrow(/GH_TOKEN/)
  })
})

describe('the secrets a Claude Code run signs in with', () => {
  it('refuses without a terminal, naming what to set', async () => {
    await expect(claudeCodeCredentials(setup())).rejects.toThrow(/CLAUDE_CODE_OAUTH_TOKEN/)
  })

  it('starts claude setup-token at a terminal and takes the pasted token', async () => {
    const prompt = answers(' sk-ant-oat01-pasted \n', 'n')
    expect(await claudeCodeCredentials(setup({ prompt }))).toEqual({ oauthToken: 'sk-ant-oat01-pasted' })
    expect(calls()).toEqual(['claude setup-token', 'claude -p'])
  })

  it("starts the claude of the setup's environment, not the one of the process", async () => {
    mkdirSync(join(dir, 'process-bin'))
    writeFileSync(join(dir, 'process-bin', 'claude'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
    vi.stubEnv('PATH', testEnv({ fakes: [join(dir, 'process-bin')] }).PATH)
    const prompt = answers('sk-ant-oat01-pasted', 'n')
    expect(await claudeCodeCredentials(setup({ prompt }))).toEqual({ oauthToken: 'sk-ant-oat01-pasted' })
    expect(calls()).toEqual(['claude setup-token', 'claude -p'])
  })

  it('joins a pasted token wrapped over lines and indented', async () => {
    const prompt = answers('sk-ant-oat01-first\r\n    half-second_half\n', 'n')
    expect(await claudeCodeCredentials(setup({ prompt }))).toEqual({ oauthToken: 'sk-ant-oat01-firsthalf-second_half' })
  })

  it('refuses pasted text that is not a token, without trying it', async () => {
    await expect(claudeCodeCredentials(setup({ prompt: answers('sk-ant-oat01-abc│def') }))).rejects.toThrow(
      'the pasted text is not a Claude Code token',
    )
    expect(calls()).toEqual(['claude setup-token'])
  })

  it('saves the pasted token, readable by the user alone, when asked to', async () => {
    const say = vi.fn()
    await claudeCodeCredentials(setup({ prompt: answers('sk-ant-oat01-fresh', ''), say }))
    expect(readFileSync(saved(), 'utf8')).toBe('sk-ant-oat01-fresh\n')
    expect(statSync(saved()).mode & 0o777).toBe(0o600)
    expect(say).toHaveBeenCalledWith(`saved to ${saved()}`)
  })

  it('saves nothing when told not to', async () => {
    await claudeCodeCredentials(setup({ prompt: answers('sk-ant-oat01-fresh', 'n') }))
    expect(existsSync(saved())).toBe(false)
  })

  it('takes the saved token on the next run, without asking', async () => {
    save('sk-ant-oat01-saved')
    const prompt = answers()
    expect(await claudeCodeCredentials(setup({ prompt }))).toEqual({ oauthToken: 'sk-ant-oat01-saved' })
    expect(prompt).not.toHaveBeenCalled()
  })

  it('takes an exported OAuth token before the saved token', async () => {
    save('sk-ant-oat01-saved')
    const env = { ...shell(), CLAUDE_CODE_OAUTH_TOKEN: 'cc' }
    expect(await claudeCodeCredentials(setup({ env }))).toEqual({ oauthToken: 'cc' })
  })

  it('takes the saved token before an exported API key, saying the key is not used', async () => {
    save('sk-ant-oat01-saved')
    const say = vi.fn()
    const env = { ...shell(), ANTHROPIC_API_KEY: 'bad' }
    expect(await claudeCodeCredentials(setup({ env, say }))).toEqual({ oauthToken: 'sk-ant-oat01-saved' })
    expect(say).toHaveBeenCalledWith(
      `Claude Code sessions use the token saved in ${saved()}; ANTHROPIC_API_KEY is set too and not used`,
    )
  })

  it('takes the saved token before an exported API key, without trying it, when the process that started this one checked it', async () => {
    save('sk-ant-oat01-saved')
    const env = { ...shell(), ANTHROPIC_API_KEY: 'bad' }
    expect(await claudeCodeCredentials(setup({ env, checked: true }))).toEqual({ oauthToken: 'sk-ant-oat01-saved' })
    expect(calls()).toEqual([])
  })

  it('says nothing comes first once the fresh token replacing a rejected API key is saved', async () => {
    const say = vi.fn()
    const env = { ...shell(), ANTHROPIC_API_KEY: 'bad' }
    await claudeCodeCredentials(setup({ env, prompt: answers('sk-ant-oat01-fresh', 'y'), say }))
    expect(say).toHaveBeenCalledWith(`saved to ${saved()}`)
    expect(say).not.toHaveBeenCalledWith(expect.stringContaining('still comes first'))
  })

  it('replaces a saved token the API rejects with a fresh login', async () => {
    save('sk-ant-oat01-bad')
    const say = vi.fn()
    const prompt = answers('sk-ant-oat01-fresh', 'y')
    expect(await claudeCodeCredentials(setup({ prompt, say }))).toEqual({ oauthToken: 'sk-ant-oat01-fresh' })
    expect(say).toHaveBeenCalledWith(`the token saved in ${saved()} is rejected (401: Invalid API key)`)
    expect(readFileSync(saved(), 'utf8')).toBe('sk-ant-oat01-fresh\n')
  })

  it('says to unset the rejected exported token once the fresh one is saved', async () => {
    const say = vi.fn()
    const env = { ...shell(), CLAUDE_CODE_OAUTH_TOKEN: 'bad' }
    await claudeCodeCredentials(setup({ env, prompt: answers('sk-ant-oat01-fresh', 'y'), say }))
    expect(say).toHaveBeenCalledWith('CLAUDE_CODE_OAUTH_TOKEN still comes first: unset it in your shell')
  })

  it('refuses a saved token others can read, naming the command that fixes it', async () => {
    save('sk-ant-oat01-saved', 0o644)
    await expect(claudeCodeCredentials(setup())).rejects.toThrow(`run \`chmod 600 ${saved()}\``)
  })

  it('keeps the OAuth token the API accepts', async () => {
    expect(await claudeCodeCredentials(setup({ env: { ...shell(), CLAUDE_CODE_OAUTH_TOKEN: 'cc' } }))).toEqual({
      oauthToken: 'cc',
    })
    expect(calls()).toEqual(['claude -p'])
  })

  it('keeps the OAuth token without trying it, when the process that started this one checked it', async () => {
    const env = { ...shell(), CLAUDE_CODE_OAUTH_TOKEN: 'cc' }
    expect(await claudeCodeCredentials(setup({ env, checked: true }))).toEqual({ oauthToken: 'cc' })
    expect(calls()).toEqual([])
  })

  it('tries and keeps the OAuth token alone, when the API key is set too', async () => {
    const env = { ...shell(), CLAUDE_CODE_OAUTH_TOKEN: 'cc', ANTHROPIC_API_KEY: 'bad' }
    expect(await claudeCodeCredentials(setup({ env }))).toEqual({ oauthToken: 'cc' })
  })

  it('starts claude setup-token at a terminal when the API rejects the credential', async () => {
    const say = vi.fn()
    const env = { ...shell(), ANTHROPIC_API_KEY: 'bad' }
    expect(await claudeCodeCredentials(setup({ env, prompt: answers('sk-ant-oat01-fresh', 'n'), say }))).toEqual({
      oauthToken: 'sk-ant-oat01-fresh',
    })
    expect(say).toHaveBeenCalledWith('ANTHROPIC_API_KEY is rejected (401: Invalid API key)')
  })

  it('refuses a rejected credential without a terminal, naming it', async () => {
    await expect(claudeCodeCredentials(setup({ env: { ...shell(), ANTHROPIC_API_KEY: 'bad' } }))).rejects.toThrow(
      'ANTHROPIC_API_KEY is rejected (401: Invalid API key)',
    )
  })

  it('refuses a pasted token the API rejects', async () => {
    await expect(claudeCodeCredentials(setup({ prompt: answers('sk-ant-oat01-bad') }))).rejects.toThrow(
      'the pasted token is rejected',
    )
  })

  it('refuses an empty pasted token', async () => {
    await expect(claudeCodeCredentials(setup({ prompt: async () => '  \n' }))).rejects.toThrow(
      'no Claude Code token given',
    )
  })

  it('refuses when claude setup-token fails, without asking for a token', async () => {
    writeFileSync(join(dir, 'bin', 'claude'), '#!/bin/sh\nexit 1\n')
    const prompt = answers('sk-ant-oat01-token')
    await expect(claudeCodeCredentials(setup({ prompt }))).rejects.toThrow('`claude setup-token` failed')
    expect(prompt).not.toHaveBeenCalled()
  })
})

describe('the models the check of a Claude Code token tries', () => {
  const models = { fast: 'claude-haiku-4-5', balanced: 'claude-sonnet-5-5', deep: 'claude-opus-5-5' }

  it("tries the token on the project's fast model alone", async () => {
    const env = { ...shell(), CLAUDE_CODE_OAUTH_TOKEN: 'cc' }
    expect(await claudeCodeCredentials(setup({ env, models }))).toEqual({ oauthToken: 'cc' })
    expect(lines('probes')).toEqual(['claude-haiku-4-5 vertex= project= region= token=cc key='])
  })

  it('tries the token on haiku without the models of a project', async () => {
    await claudeCodeCredentials(setup({ env: { ...shell(), CLAUDE_CODE_OAUTH_TOKEN: 'cc' } }))
    expect(probedModels()).toEqual(['haiku'])
  })

  it.each([401, 403])('refuses a token the fast model answers %s for, naming the status', async (status) => {
    answer('claude-haiku-4-5', { status: status, message: 'Denied' })
    const env = { ...shell(), CLAUDE_CODE_OAUTH_TOKEN: 'cc' }
    await expect(claudeCodeCredentials(setup({ env, models }))).rejects.toThrow(
      `CLAUDE_CODE_OAUTH_TOKEN is rejected (${status}: Denied)`,
    )
  })

  it("keeps the token another tier's model refuses", async () => {
    answer('claude-opus-5-5', { status: 403, message: 'Denied' })
    const env = { ...shell(), CLAUDE_CODE_OAUTH_TOKEN: 'cc' }
    expect(await claudeCodeCredentials(setup({ env, models }))).toEqual({ oauthToken: 'cc' })
  })
})

describe('the Google Vertex AI settings a Claude Code run signs in with', () => {
  const models = { fast: 'claude-haiku-4-5', balanced: 'claude-sonnet-5-5', deep: 'claude-opus-5-5' }
  const vertex = (variables: Record<string, string> = {}) => ({
    ...shell(),
    CLAUDE_CODE_USE_VERTEX: '1',
    ANTHROPIC_VERTEX_PROJECT_ID: 'acme-ai',
    ...variables,
  })

  it('starts on Vertex with no token, no API key and no terminal, saying its project', async () => {
    const say = vi.fn()
    expect(await claudeCodeCredentials(setup({ env: vertex(), say, models }))).toEqual({
      useVertex: '1',
      vertexProject: 'acme-ai',
    })
    expect(say).toHaveBeenCalledWith('Claude Code sessions use Google Vertex AI, project acme-ai')
    expect(calls()).not.toContain('claude setup-token')
  })

  it('keeps the Vertex settings set, the model regions included, and gives them to the check', async () => {
    const env = vertex({
      CLOUD_ML_REGION: 'global',
      GOOGLE_APPLICATION_CREDENTIALS: '/keys/acme.json',
      ANTHROPIC_DEFAULT_OPUS_MODEL: 'claude-opus-5-5',
      VERTEX_REGION_CLAUDE_HAIKU_4_5: 'us-east5',
      VERTEX_REGION_CLAUDE_OPUS_5_5: '',
    })
    expect(await claudeCodeCredentials(setup({ env, models }))).toEqual({
      useVertex: '1',
      vertexProject: 'acme-ai',
      region: 'global',
      googleCredentials: '/keys/acme.json',
      opusModel: 'claude-opus-5-5',
      regions: { VERTEX_REGION_CLAUDE_HAIKU_4_5: 'us-east5' },
    })
    expect(lines('probes')).toContain('claude-haiku-4-5 vertex=1 project=acme-ai region=us-east5 token= key=')
  })

  it('prefers Vertex to a token, a saved token others can read and an API key, naming each and passing none', async () => {
    save('sk-ant-oat01-saved', 0o644)
    const say = vi.fn()
    const env = vertex({ CLAUDE_CODE_OAUTH_TOKEN: 'cc', ANTHROPIC_API_KEY: 'key' })
    expect(await claudeCodeCredentials(setup({ env, say, models }))).toEqual({
      useVertex: '1',
      vertexProject: 'acme-ai',
    })
    expect(say).toHaveBeenCalledWith(
      `Claude Code sessions use Google Vertex AI, project acme-ai; CLAUDE_CODE_OAUTH_TOKEN is set too and not used; the token saved in ${saved()} is set too and not used; ANTHROPIC_API_KEY is set too and not used`,
    )
    expect(lines('probes')).toEqual([
      'claude-haiku-4-5 vertex=1 project=acme-ai region= token= key=',
      'claude-opus-5-5 vertex=1 project=acme-ai region= token= key=',
      'claude-sonnet-5-5 vertex=1 project=acme-ai region= token= key=',
    ])
  })

  it("tries the three tiers' models at the same time", async () => {
    writeFileSync(join(dir, 'slow'), '')
    onTestFinished(() => rmSync(join(dir, 'slow'), { force: true }))
    await claudeCodeCredentials(setup({ env: vertex(), models }))
    expect(lines('overlaps')).toEqual(['claude-haiku-4-5 3', 'claude-opus-5-5 3', 'claude-sonnet-5-5 3'])
  })

  it('tries a model two tiers share once', async () => {
    await claudeCodeCredentials(setup({ env: vertex(), models: { ...models, fast: 'claude-sonnet-5-5' } }))
    expect(probedModels()).toEqual(['claude-opus-5-5', 'claude-sonnet-5-5'])
  })

  it("tries Claude Code's default models without the models of a project", async () => {
    await claudeCodeCredentials(setup({ env: vertex() }))
    expect(probedModels()).toEqual(['haiku', 'opus', 'sonnet'])
  })

  it.each([401, 403, 404])(
    'refuses a model Vertex answers %s for, naming it, without a login even at a terminal',
    async (status) => {
      answer('claude-opus-5-5', { status: status, message: 'Not allowed' })
      const prompt = answers('sk-ant-oat01-fresh', 'y')
      const refusal = claudeCodeCredentials(setup({ env: vertex(), prompt, models }))
      await expect(refusal).rejects.toBeInstanceOf(CredentialsError)
      await expect(refusal).rejects.toThrow(
        new CredentialsError(`Vertex refuses claude-opus-5-5 (${status}: Not allowed)`),
      )
      expect(prompt).not.toHaveBeenCalled()
      expect(calls()).not.toContain('claude setup-token')
    },
  )

  it('refuses each model Vertex refuses, one line each', async () => {
    answer('claude-haiku-4-5', { status: 404, message: 'Publisher model not found' })
    answer('claude-opus-5-5', { status: 403, message: 'Permission denied' })
    await expect(claudeCodeCredentials(setup({ env: vertex(), models }))).rejects.toThrow(
      'Vertex refuses claude-haiku-4-5 (404: Publisher model not found)\nVertex refuses claude-opus-5-5 (403: Permission denied)',
    )
  })

  it('warns of a model Vertex answers 429 for, and keeps Vertex', async () => {
    answer('claude-sonnet-5-5', { status: 429, message: 'Quota exceeded' })
    const say = vi.fn()
    expect(await claudeCodeCredentials(setup({ env: vertex(), say, models }))).toEqual({
      useVertex: '1',
      vertexProject: 'acme-ai',
    })
    expect(say).toHaveBeenCalledWith('warning: Vertex answers 429 for claude-sonnet-5-5: Quota exceeded')
  })

  it('keeps Vertex when a model answers another error', async () => {
    answer('claude-opus-5-5', { status: 500, message: 'Internal error' })
    const say = vi.fn()
    expect(await claudeCodeCredentials(setup({ env: vertex(), say, models }))).toEqual({
      useVertex: '1',
      vertexProject: 'acme-ai',
    })
    expect(say).not.toHaveBeenCalledWith(expect.stringContaining('warning'))
  })

  it('keeps Vertex without trying it, when the process that started this one checked it', async () => {
    expect(await claudeCodeCredentials(setup({ env: vertex(), checked: true, models }))).toEqual({
      useVertex: '1',
      vertexProject: 'acme-ai',
    })
    expect(calls()).toEqual([])
  })
})

describe('the variables of the harness a viewer logs in to as it starts', () => {
  it('names the Vertex settings and model regions, and none of the tokens also set', async () => {
    const env = {
      ...shell(),
      CLAUDE_CODE_USE_VERTEX: '1',
      ANTHROPIC_VERTEX_PROJECT_ID: 'acme-ai',
      VERTEX_REGION_CLAUDE_HAIKU_4_5: 'us-east5',
      CLAUDE_CODE_OAUTH_TOKEN: 'cc',
    }
    const prompt = answers()
    expect(await harnessCredentials('claude-code', setup({ env, prompt }))).toEqual({
      CLAUDE_CODE_USE_VERTEX: '1',
      ANTHROPIC_VERTEX_PROJECT_ID: 'acme-ai',
      VERTEX_REGION_CLAUDE_HAIKU_4_5: 'us-east5',
    })
    expect(prompt).not.toHaveBeenCalled()
  })

  it('names the OAuth token pasted for Claude Code, in place of the rejected API key', async () => {
    const env = { ...shell(), ANTHROPIC_API_KEY: 'bad' }
    expect(await harnessCredentials('claude-code', setup({ env, prompt: answers('sk-ant-oat01-fresh', 'n') }))).toEqual(
      {
        CLAUDE_CODE_OAUTH_TOKEN: 'sk-ant-oat01-fresh',
      },
    )
  })

  it('names the GitHub token gh auth login gives Copilot', async () => {
    expect(await harnessCredentials('copilot', setup({ prompt: async () => '' }))).toEqual({ GH_TOKEN: 'gho_token' })
  })

  it('refuses without a terminal with the error the viewer advises a restart of bernard view on', async () => {
    await expect(harnessCredentials('claude-code', setup())).rejects.toBeInstanceOf(CredentialsError)
    await expect(harnessCredentials('copilot', setup())).rejects.toBeInstanceOf(CredentialsError)
  })
})
