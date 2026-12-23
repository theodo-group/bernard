import { CODE_REVIEW_HANDOFF } from '@bernard/contracts/handoffs/code-review'
import { z } from 'zod'

const ReviewHandoffSchema = z.object({ findings: CODE_REVIEW_HANDOFF.findings })

export type KeptFinding = z.infer<typeof ReviewHandoffSchema>['findings'][number]

export function findingsOf(handoff: string): KeptFinding[] {
  let json: unknown
  try {
    json = JSON.parse(handoff)
  } catch {
    return []
  }
  const parsed = ReviewHandoffSchema.safeParse(json)
  return parsed.success ? parsed.data.findings : []
}
