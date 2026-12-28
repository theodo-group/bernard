import type { FactoryVersion } from '@bernard/contracts/record/record'
import { FACTORY_VERSION } from '#cli/package.ts'
import { exec } from '#cli/processes/process.ts'

export async function factoryVersion(root: string): Promise<FactoryVersion> {
  const { code, stdout } = await exec('git', { args: ['log', '-1', '--format=%H', '--', '.factory'], cwd: root })
  const overlay = code === 0 ? stdout.trim() : ''
  return { version: FACTORY_VERSION, ...(overlay !== '' && { overlay }) }
}
