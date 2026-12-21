import type { EnvOf, EnvSpec } from '@bernard/contracts/env'

/** What the GitHub tracker reads from the environment: no secret is kept in the overlay. */
export const GITHUB_TRACKER_ENV = {
  repo: { name: 'GITHUB_TRACKER_REPO', secret: false },
  project: { name: 'GITHUB_TRACKER_PROJECT', secret: false },
  token: { name: 'GH_TOKEN', secret: true },
  apiUrl: { name: 'GITHUB_API_URL', secret: false },
} as const satisfies EnvSpec

export type GithubTrackerEnv = EnvOf<typeof GITHUB_TRACKER_ENV>
