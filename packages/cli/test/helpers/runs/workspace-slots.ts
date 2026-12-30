import { DEFAULT_MAX_WORKSPACES } from '@bernard/contracts/config'
import { CoderWorkspaceSlots } from '#cli/adapters/coder/workspace/slots.ts'
import { LocalWorkspaceSlots } from '#cli/adapters/local/workspace-slots.ts'
import type { CreateWorkspaceSlots } from '#cli/runners/working-copy/feature-slot.ts'

export const createWorkspaceSlots: CreateWorkspaceSlots = (runner, { root, scratch, env }) =>
  runner?.type === 'coder'
    ? new CoderWorkspaceSlots({ env, template: runner.template }, { limit: runner.maxWorkspaces })
    : new LocalWorkspaceSlots({ root, scratch }, { limit: runner?.maxWorkspaces ?? DEFAULT_MAX_WORKSPACES })
