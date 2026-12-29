import type { FeatureName } from '@bernard/contracts/ids'
import type { FeatureSlot } from '#cli/runners/working-copy/feature-slot.ts'
import { listed } from '../list.ts'
import { workspaceName } from '../workspace-name.ts'
import { coderWorkspaceSlots, holdsWorkspaceSlot } from './slots.ts'

export function coderFeatureSlot(
  { env, template }: { env: Record<string, string | undefined>; template: string },
  { feature, limit }: { feature: FeatureName; limit: number },
): FeatureSlot {
  const slots = coderWorkspaceSlots({ env, template }, { limit })
  const name = workspaceName(feature)
  return {
    limit,
    held: slots.held,
    holding: async () => {
      const existing = (await listed(env)).get(name)
      return existing !== undefined && holdsWorkspaceSlot(existing)
    },
    take: () => slots.keep({ kind: 'feature', name }),
    handOver: () => undefined,
    release: () => slots.release(name),
  }
}
