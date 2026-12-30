import type { FactoryConfig } from '@bernard/contracts/config'
import type { WorkspaceSlotCount, WorkspaceSlots } from './workspace-slots.ts'

export interface FeatureSlot {
  limit: number
  held: () => Promise<WorkspaceSlotCount>
  holding: () => Promise<boolean>
  take: () => Promise<void>
  handOver: (pid: number) => void
  release: () => void
}

export type CreateWorkspaceSlots = (
  config: FactoryConfig['adapters']['runner'],
  options: { root: string; scratch: string; env: Record<string, string | undefined> },
) => WorkspaceSlots
