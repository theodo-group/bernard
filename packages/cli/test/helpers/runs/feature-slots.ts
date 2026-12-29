import { DEFAULT_MAX_WORKSPACES } from '@bernard/contracts/config'
import { coderFeatureSlot } from '#cli/adapters/coder/workspace/feature-slot.ts'
import { localFeatureSlot } from '#cli/adapters/local/feature-slot.ts'
import type { CreateFeatureSlot } from '#cli/runners/working-copy/feature-slot.ts'

export const createFeatureSlot: CreateFeatureSlot = (runner, { root, scratch, feature, env }) =>
  runner?.type === 'coder'
    ? coderFeatureSlot({ env, template: runner.template }, { feature, limit: runner.maxWorkspaces })
    : localFeatureSlot({ root, scratch }, { feature, limit: runner?.maxWorkspaces ?? DEFAULT_MAX_WORKSPACES })
