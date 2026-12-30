import type { RecordOwner } from '@bernard/orchestrator/record/layout'
import {
  type WorkspaceSlotClaim,
  type WorkspaceSlotCount,
  WorkspaceSlots,
} from '#cli/runners/working-copy/workspace-slots.ts'

interface FakeSource {
  count: () => Promise<WorkspaceSlotCount>
  take: (claim: WorkspaceSlotClaim) => Promise<() => void>
  adopt?: (claim: WorkspaceSlotClaim) => (() => void) | undefined
}

class FakeWorkspaceSlots extends WorkspaceSlots {
  private readonly source: FakeSource

  constructor(source: FakeSource, options: { limit: number; pollMs?: number }) {
    super(options)
    this.source = source
  }

  held() {
    return this.source.count()
  }

  protected nameOf({ feature, ticket }: RecordOwner) {
    return `${feature}-${ticket ?? 'plan'}`
  }

  protected take(claim: WorkspaceSlotClaim) {
    return this.source.take(claim)
  }

  protected adopt(claim: WorkspaceSlotClaim) {
    return this.source.adopt?.(claim)
  }

  protected async isHolding() {
    return false
  }

  protected refuseDriven() {}

  protected handTo() {}
}

export const fakeSlots = (
  source: Partial<FakeSource> = {},
  options: { limit: number; pollMs?: number } = { limit: 6 },
) =>
  new FakeWorkspaceSlots(
    { count: async () => ({ features: 0, total: 0 }), take: async () => () => undefined, ...source },
    options,
  )
