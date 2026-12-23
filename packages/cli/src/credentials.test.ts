import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CredentialsError, claudeCodeCredentials } from './credentials.ts'

const home = () => mkdtempSync(join(tmpdir(), 'factory-credentials-'))

describe('the Claude Code credential of a run session', () => {
  it('refuses a working copy whose environment has none, naming the variables to set or forward', async () => {
    await expect(
      claudeCodeCredentials({ prompt: undefined, env: { HOME: home() }, say: () => undefined, checked: true }),
    ).rejects.toThrow(
      new CredentialsError(
        "no Claude Code token: set CLAUDE_CODE_OAUTH_TOKEN (`claude setup-token`), ANTHROPIC_API_KEY, or CLAUDE_CODE_USE_VERTEX=1 with ANTHROPIC_VERTEX_PROJECT_ID in the working copy's environment, or forward it with `--forward <NAME>`",
      ),
    )
  })

  it('refuses Vertex without its project, naming the variable to set', async () => {
    const env = { HOME: home(), CLAUDE_CODE_USE_VERTEX: '1', CLAUDE_CODE_OAUTH_TOKEN: 'cc' }

    await expect(claudeCodeCredentials({ env, say: () => undefined, checked: true })).rejects.toThrow(
      new CredentialsError('CLAUDE_CODE_USE_VERTEX=1 needs ANTHROPIC_VERTEX_PROJECT_ID'),
    )
  })

  it.each(['0', 'false', ''])('reads CLAUDE_CODE_USE_VERTEX=%j as not set, keeping the API key', async (value) => {
    const env = {
      HOME: home(),
      CLAUDE_CODE_USE_VERTEX: value,
      ANTHROPIC_VERTEX_PROJECT_ID: 'acme-ai',
      ANTHROPIC_API_KEY: 'key',
    }

    expect(await claudeCodeCredentials({ env, say: () => undefined, checked: true })).toEqual({ apiKey: 'key' })
  })
})
