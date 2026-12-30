import type { RecordOwner } from '@bernard/orchestrator/record/layout'
import {
  type WorkspaceSlotClaim,
  type WorkspaceSlotKind,
  WorkspaceSlots,
} from '#cli/runners/working-copy/workspace-slots.ts'
import { type ListedWorkspace, listed } from '../list.ts'
import { isFeatureWorkspace, workspaceName } from '../workspace-name.ts'

const HOLDING = new Set(['pending', 'starting', 'running'])

export const holdsWorkspaceSlot = ({ status }: Pick<ListedWorkspace, 'status'>) => HOLDING.has(status)

function kindOf(name: string): WorkspaceSlotKind {
  return isFeatureWorkspace(name) ? 'feature' : 'ticket'
}

export class CoderWorkspaceSlots extends WorkspaceSlots {
  private readonly env: Record<string, string | undefined>
  private readonly template: string
  // A slot this process took counts before `coder list` shows its workspace starting: the next claim cannot take it too.
  private readonly taken = new Map<string, WorkspaceSlotKind>()

  constructor(
    { env, template }: { env: Record<string, string | undefined>; template: string },
    options: { limit: number; pollMs?: number | undefined },
  ) {
    super(options)
    this.env = env
    this.template = template
  }

  async held() {
    const kinds = new Map(this.taken)
    for (const [name, workspace] of await listed(this.env)) {
      if (workspace.template === this.template && holdsWorkspaceSlot(workspace) && !kinds.has(name)) {
        kinds.set(name, kindOf(name))
      }
    }
    const all = [...kinds.values()]
    return { features: all.filter((kind) => kind === 'feature').length, total: all.length }
  }

  protected nameOf({ feature, ticket }: RecordOwner) {
    return workspaceName(feature, ticket)
  }

  protected async take({ kind, name }: WorkspaceSlotClaim) {
    this.taken.set(name, kind)
    return () => {
      this.taken.delete(name)
    }
  }

  protected adopt() {
    return undefined
  }

  protected async isHolding({ name }: WorkspaceSlotClaim) {
    const existing = (await listed(this.env)).get(name)
    return existing !== undefined && holdsWorkspaceSlot(existing)
  }

  protected refuseDriven() {}

  protected handTo() {}
}
