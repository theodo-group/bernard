import {
  type WorkspaceSlotCount,
  type WorkspaceSlotKind,
  type WorkspaceSlots,
  workspaceSlots,
} from '#cli/runners/working-copy/workspace-slots.ts'
import { type ListedWorkspace, listed } from '../list.ts'
import { isFeatureWorkspace } from '../workspace-name.ts'

const HOLDING = new Set(['pending', 'starting', 'running'])

export const holdsWorkspaceSlot = ({ status }: Pick<ListedWorkspace, 'status'>) => HOLDING.has(status)

function kindOf(name: string): WorkspaceSlotKind {
  return isFeatureWorkspace(name) ? 'feature' : 'ticket'
}

export function coderWorkspaceSlots(
  { env, template }: { env: Record<string, string | undefined>; template: string },
  { limit, pollMs }: { limit: number; pollMs?: number | undefined },
): WorkspaceSlots {
  // A slot this process took counts before `coder list` shows its workspace starting: the next claim cannot take it too.
  const taken = new Map<string, WorkspaceSlotKind>()
  async function count(): Promise<WorkspaceSlotCount> {
    const kinds = new Map(taken)
    for (const [name, workspace] of await listed(env)) {
      if (workspace.template === template && holdsWorkspaceSlot(workspace) && !kinds.has(name)) {
        kinds.set(name, kindOf(name))
      }
    }
    const all = [...kinds.values()]
    return { features: all.filter((kind) => kind === 'feature').length, total: all.length }
  }
  return workspaceSlots(
    {
      count,
      take: async ({ kind, name }) => {
        taken.set(name, kind)
        return () => taken.delete(name)
      },
    },
    { limit, pollMs },
  )
}
