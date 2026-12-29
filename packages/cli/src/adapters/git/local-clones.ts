import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import type { Source } from './remote.ts'

export const clonesFolder = ({ root, scratch }: { root: string; scratch: string }) =>
  join(resolve(root, scratch), 'records')

export const localClones =
  ({ clones, branch }: { clones: string; branch: string }) =>
  async (feature?: FeatureName): Promise<Source[]> => {
    const names = feature === undefined ? await readdir(clones).catch(() => []) : [feature]
    return names
      .filter((name) => existsSync(join(clones, name, '.git')))
      .map((name) => ({ cwd: join(clones, name), ref: `refs/heads/${branch}`, feature: FeatureName.parse(name) }))
  }
