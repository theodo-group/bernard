import { exec } from './processes/process.ts'

export const STARTED_BY = 'BERNARD_STARTED_BY'

export async function authorOf(root: string, env: Record<string, string | undefined>): Promise<string> {
  const { stdout } = await exec('git', { args: ['config', 'user.name'], cwd: root })
  return stdout.trim() || env.USER || 'unknown'
}

export async function startedByOf(root: string, env: Record<string, string | undefined>): Promise<string> {
  return env[STARTED_BY] || (await authorOf(root, env))
}
