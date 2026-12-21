import type { EnvOf, EnvSpec } from '@bernard/contracts/env'

/** The variables the Coder runner reads: the Coder to log in to, the token its template clones with, its config, and the workspace a session runs in. */
export const CODER_ENV = {
  url: { name: 'CODER_URL', secret: false },
  sessionToken: { name: 'CODER_SESSION_TOKEN', secret: true },
  ghToken: { name: 'GH_TOKEN', secret: true },
  githubToken: { name: 'GITHUB_TOKEN', secret: true },
  workspaceName: { name: 'CODER_WORKSPACE_NAME', secret: false },
  configHome: { name: 'XDG_CONFIG_HOME', secret: false },
} as const satisfies EnvSpec

export type CoderEnv = EnvOf<typeof CODER_ENV>
