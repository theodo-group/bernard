import type { EnvSpec } from '@bernard/contracts/env'

/**
 * The variables the forges' tools sign in with, and find their sign-in under: a session runs `bernard pull-request`,
 * which drives `gh`, `glab` or `az` as the developer, who may sign in with a token rather than a login.
 */
export const FORGE_ENV = {
  configHome: { name: 'XDG_CONFIG_HOME', secret: false },
  ghToken: { name: 'GH_TOKEN', secret: true },
  githubToken: { name: 'GITHUB_TOKEN', secret: true },
  ghEnterpriseToken: { name: 'GH_ENTERPRISE_TOKEN', secret: true },
  ghHost: { name: 'GH_HOST', secret: false },
  ghConfigDir: { name: 'GH_CONFIG_DIR', secret: false },
  gitlabToken: { name: 'GITLAB_TOKEN', secret: true },
  glabConfigDir: { name: 'GLAB_CONFIG_DIR', secret: false },
  azurePat: { name: 'AZURE_DEVOPS_EXT_PAT', secret: true },
  azureConfigDir: { name: 'AZURE_CONFIG_DIR', secret: false },
} as const satisfies EnvSpec
