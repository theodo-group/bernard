import type { EnvOf, EnvSpec } from '@bernard/contracts/env'

/** What the Jira adapter reads from the environment: no secret is kept in the overlay. */
export const JIRA_ENV = {
  baseUrl: { name: 'JIRA_BASE_URL', secret: false },
  email: { name: 'JIRA_EMAIL', secret: false },
  apiToken: { name: 'JIRA_API_TOKEN', secret: true },
  project: { name: 'JIRA_PROJECT', secret: false },
} as const satisfies EnvSpec

export type JiraEnv = EnvOf<typeof JIRA_ENV>
