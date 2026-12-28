import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { signInToken } from '#cli/adapters/github/token.ts'
import {
  CredentialsError,
  type CredentialsSetup,
  claudeCodeCredentials,
  copilotCredentials,
  harnessCredentials,
} from '#cli/credentials.ts'
import { testEnv } from './helpers/test-env.ts'

// A fake `gh` and `claude` on PATH: they log their calls, and `gh` serves a token once logged in.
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
  case "\${ANTHROPIC_API_KEY:-\${CLAUDE_CODE_OAUTH_TOKEN:-}}" in
    *bad) echo '{"type":"result","is_error":true,"api_error_status":401,"result":"Invalid API key"}' ;;
  esac
fi
`

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'factory-credentials-'))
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

const calls = () => (existsSync(join(dir, 'calls')) ? readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n') : [])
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

describe('the variables of the harness a viewer logs in to as it starts', () => {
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
