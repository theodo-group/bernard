import type { FeatureName } from '@bernard/contracts/ids'
import { FeatureHeldError, handLock, heldBy, holderOf } from '#cli/processes/lock.ts'
import type { FeatureSlot } from '#cli/runners/working-copy/feature-slot.ts'
import type { WorkspaceSlotClaim } from '#cli/runners/working-copy/workspace-slots.ts'
import { claimFile, localWorkspaceSlots, slotsDir } from './workspace-slots.ts'
import { worktreeName } from './worktrees.ts'

export function localFeatureSlot(
  checkout: { root: string; scratch: string },
  { feature, limit }: { feature: FeatureName; limit: number },
): FeatureSlot {
  const slots = localWorkspaceSlots(checkout, { limit })
  const claim: WorkspaceSlotClaim = { kind: 'feature', name: worktreeName({ feature }) }
  const file = claimFile(slotsDir(checkout), claim)
  return {
    limit,
    held: slots.held,
    take: async () => {
      const holder = holderOf(file)
      if (holder !== undefined) {
        throw new FeatureHeldError(heldBy(feature)(holder))
      }
      await slots.keep(claim)
    },
    handOver: (pid) => {
      handLock(file, pid)
      slots.release(claim.name)
    },
    release: () => slots.release(claim.name),
  }
}
