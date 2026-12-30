import { type EnvSpec, readEnv } from '@bernard/contracts/env'
import { exec } from './processes/process.ts'

export const STARTED_BY = 'BERNARD_STARTED_BY'

const AUTHOR_ENV = {
  startedBy: { name: STARTED_BY, secret: false },
  user: { name: 'USER', secret: false },
} as const satisfies EnvSpec

export async function authorOf(root: string, env: Record<string, string | undefined>): Promise<string> {
  const { stdout } = await exec('git', { args: ['config', 'user.name'], cwd: root })
  return stdout.trim() || readEnv(AUTHOR_ENV, env).user || 'unknown'
}

export async function startedByOf(root: string, env: Record<string, string | undefined>): Promise<string> {
  return readEnv(AUTHOR_ENV, env).startedBy || (await authorOf(root, env))
}
