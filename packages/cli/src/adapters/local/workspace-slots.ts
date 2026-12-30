import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { FeatureName } from '@bernard/contracts/ids'
import type { RecordOwner } from '@bernard/orchestrator/record/layout'
import { adoptLock, FeatureHeldError, handLock, heldBy, holderOf, takeLock } from '#cli/processes/lock.ts'
import { type WorkspaceSlotClaim, WorkspaceSlots } from '#cli/runners/working-copy/workspace-slots.ts'
import { worktreeName } from './worktrees.ts'

export class LocalWorkspaceSlots extends WorkspaceSlots {
  private readonly dir: string
  private readonly launchedBy: number | undefined

  constructor(
    { root, scratch }: { root: string; scratch: string },
    { launchedBy, ...options }: { limit: number; pollMs?: number | undefined; launchedBy?: number | undefined },
  ) {
    super(options)
    this.dir = join(root, scratch, 'slots')
    this.launchedBy = launchedBy
  }

  async held() {
    const claims = existsSync(this.dir) ? readdirSync(this.dir).filter((name) => name.endsWith('.lock')) : []
    const live = claims.filter((name) => holderOf(join(this.dir, name)) !== undefined)
    return { features: live.filter((name) => name.startsWith('feature.')).length, total: live.length }
  }

  protected nameOf(owner: RecordOwner) {
    return worktreeName(owner)
  }

  protected async take(claim: WorkspaceSlotClaim) {
    return takeLock(this.fileOf(claim), {
      refused: ({ pid, since }) => `${claim.name} holds a workspace slot for process ${pid} since ${since}`,
    })
  }

  // A claim this process holds already, as another runner of the same process took it, or that its launch took for it, is its own.
  protected adopt(claim: WorkspaceSlotClaim) {
    return adoptLock(this.fileOf(claim), this.launchedBy)
  }

  protected async isHolding() {
    return false
  }

  protected refuseDriven(feature: FeatureName) {
    const holder = holderOf(this.fileOf(this.claimOf({ feature })))
    if (holder !== undefined) {
      throw new FeatureHeldError(heldBy(feature)(holder))
    }
  }

  protected handTo(claim: WorkspaceSlotClaim, pid: number) {
    handLock(this.fileOf(claim), pid)
  }

  private fileOf({ kind, name }: WorkspaceSlotClaim) {
    return join(this.dir, `${kind}.${name}.lock`)
  }
}
