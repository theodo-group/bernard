import type { FactoryConfig } from '@bernard/contracts/config'
import type { FeatureName } from '@bernard/contracts/ids'
import type { WorkspaceSlotCount } from './workspace-slots.ts'

export interface FeatureSlot {
  limit: number
  held: () => Promise<WorkspaceSlotCount>
  holding?: () => Promise<boolean>
  take: () => Promise<void>
  handOver: (pid: number) => void
  release: () => void
}

export type CreateFeatureSlot = (
  config: FactoryConfig['adapters']['runner'],
  options: { root: string; scratch: string; feature: FeatureName; env: Record<string, string | undefined> },
) => FeatureSlot
