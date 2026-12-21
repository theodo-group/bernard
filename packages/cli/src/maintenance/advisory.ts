import { z } from 'zod'

const Severity = z.enum(['info', 'low', 'moderate', 'high', 'critical'])

export const AdvisorySchema = z.strictObject({
  package: z.string().min(1),
  severity: Severity,
  title: z.string(),
  url: z.string(),
  fix: z.string().min(1).optional(),
  broughtBy: z.array(z.string()).default([]),
})

/** A known vulnerability of a dependency. `fix` is absent when none is published, `broughtBy` names the direct dependencies. */
export type Advisory = z.infer<typeof AdvisorySchema>

export type FoundAdvisory = Advisory & { lockfile?: string }

/** Audits the production dependencies of one lockfile with the package manager it belongs to. Throws when it cannot. */
export interface Auditor {
  lockfile: string
  audit: (context: { cwd: string; env: Record<string, string | undefined> }) => Promise<Advisory[]>
}

export const AUDIT_TIMEOUT_MS = 2 * 60 * 1000
