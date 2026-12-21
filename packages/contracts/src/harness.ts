import { z } from 'zod'

export const HarnessName = z.enum(['claude-code', 'pi', 'copilot'])
export type HarnessName = z.infer<typeof HarnessName>

export const HARNESSES_READING: Record<HarnessName, readonly HarnessName[]> = {
  'claude-code': ['claude-code', 'copilot'],
  pi: ['pi'],
  copilot: ['copilot'],
}
