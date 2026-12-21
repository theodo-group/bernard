import { exec } from './process.ts'

export async function authorOf(root: string, env: Record<string, string | undefined>): Promise<string> {
  const { stdout } = await exec('git', { args: ['config', 'user.name'], cwd: root })
  return stdout.trim() || env.USER || 'unknown'
}
