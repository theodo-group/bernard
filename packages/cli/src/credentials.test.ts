import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it } from 'vitest'
import { CredentialsError, claudeCodeCredentials } from './credentials.ts'

describe('the Claude Code credential of a run session', () => {
  it('refuses a working copy whose environment has none, naming the variables to set or forward', async () => {
    const home = tempFolder('factory-credentials-')

    await expect(
      claudeCodeCredentials({ prompt: undefined, env: { HOME: home }, say: () => undefined, checked: true }),
    ).rejects.toThrow(
      new CredentialsError(
        "no Claude Code token: set CLAUDE_CODE_OAUTH_TOKEN (`claude setup-token`) or ANTHROPIC_API_KEY in the working copy's environment, or forward it with `--forward <NAME>`",
      ),
    )
  })
})
