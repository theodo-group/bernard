import type { EnvSpec } from '@bernard/contracts/env'

/** What the `mongodb` records adapter reads from the environment: its own name, so that it never collides with the app's `MONGODB_URI`. */
export const MONGODB_RECORDS_ENV = {
  uri: { name: 'BERNARD_RECORDS_MONGODB_URI', secret: true },
} as const satisfies EnvSpec
