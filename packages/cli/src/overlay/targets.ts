import type { HarnessName, RenderedFolders } from '@bernard/contracts/config'
import { claudeCode } from '@bernard/harness-claude-code'
import { copilot } from '@bernard/harness-copilot'
import { pi } from '@bernard/harness-pi'
import type { HarnessTarget } from '@bernard/render/harness'

export const TARGETS: Record<HarnessName, HarnessTarget> = { 'claude-code': claudeCode, pi, copilot }

export const RENDERED_FOLDERS: RenderedFolders = {
  'claude-code': claudeCode.renderedFolders,
  pi: pi.renderedFolders,
  copilot: copilot.renderedFolders,
}

export const UNMERGE: Record<string, (existing: unknown) => unknown> = Object.assign(
  {},
  ...Object.values(TARGETS).map(({ unmerge }) => unmerge),
)
