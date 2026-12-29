import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { adoptLock, holderOf, takeLock } from '#cli/processes/lock.ts'
import {
  type WorkspaceSlotClaim,
  type WorkspaceSlotCount,
  type WorkspaceSlots,
  workspaceSlots,
} from '#cli/runners/working-copy/workspace-slots.ts'

export const slotsDir = ({ root, scratch }: { root: string; scratch: string }) => join(root, scratch, 'slots')

export const claimFile = (dir: string, { kind, name }: WorkspaceSlotClaim) => join(dir, `${kind}.${name}.lock`)

export function localWorkspaceSlots(
  checkout: { root: string; scratch: string },
  { limit, pollMs, launchedBy }: { limit: number; pollMs?: number | undefined; launchedBy?: number | undefined },
): WorkspaceSlots {
  const dir = slotsDir(checkout)
  const count = async (): Promise<WorkspaceSlotCount> => {
    const claims = existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.lock')) : []
    const live = claims.filter((name) => holderOf(join(dir, name)) !== undefined)
    return { features: live.filter((name) => name.startsWith('feature.')).length, total: live.length }
  }
  return workspaceSlots(
    {
      count,
      take: async (claim) =>
        takeLock(claimFile(dir, claim), {
          refused: ({ pid, since }) => `${claim.name} holds a workspace slot for process ${pid} since ${since}`,
        }),
      // A claim this process holds already, as another runner of the same process took it, or that its launch took for it, is its own.
      adopt: (claim) => adoptLock(claimFile(dir, claim), launchedBy),
    },
    { limit, pollMs },
  )
}
