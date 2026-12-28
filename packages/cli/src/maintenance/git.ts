import { exec } from '#cli/processes/process.ts'

export async function git(cwd: string, ...args: string[]): Promise<string> {
  const { code, stdout, stderr } = await exec('git', { args, cwd })
  if (code !== 0) {
    throw new Error(`git ${args[0]} failed: ${stderr.trim()}`)
  }
  return stdout.trim()
}

export const emptyTree = (cwd: string) => git(cwd, 'hash-object', '-t', 'tree', '/dev/null')
