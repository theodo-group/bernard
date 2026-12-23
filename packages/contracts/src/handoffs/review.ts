import { z } from 'zod'

export const Severity = z.enum(['blocking', 'major', 'minor', 'nit'])
export type Severity = z.infer<typeof Severity>

export const FindingCategory = z.enum([
  'security',
  'naming',
  'standards',
  'architecture',
  'tests',
  'bug',
  'performance',
  'quality',
])

export const ReviewFindingSchema = z.strictObject({
  severity: Severity,
  category: FindingCategory,
  file: z.string().min(1),
  line: z.int().min(1),
  rule: z.string().min(1).nullable(),
  finding: z.string().min(1),
  fix: z.string().min(1),
  automatable: z.string().min(1).optional(),
})
export type ReviewFinding = z.infer<typeof ReviewFindingSchema>

export const ReviewerReportSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    reviewer: z.string().min(1),
    coverage: z.strictObject({
      files: z.int().min(0),
      reviewed: z.int().min(0),
      note: z.string().min(1).optional(),
    }),
    findings: z.array(ReviewFindingSchema),
  })
  .refine((r) => r.coverage.reviewed >= r.coverage.files || r.coverage.note !== undefined, {
    message: 'a reviewer that did not cover every file must say why in coverage.note',
    path: ['coverage', 'note'],
  })
export type ReviewerReport = z.infer<typeof ReviewerReportSchema>
