import type { EnvOf, EnvSpec } from '@bernard/contracts/env'

export const ASANA_ENV = {
  token: { name: 'ASANA_TOKEN', secret: true },
  project: { name: 'ASANA_PROJECT', secret: false },
  apiUrl: { name: 'ASANA_API_URL', secret: false },
} as const satisfies EnvSpec

export type AsanaEnv = EnvOf<typeof ASANA_ENV>
