import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { parseJson } from '@bernard/contracts/json'
import { z } from 'zod'
import { AdvisorySchema, AUDIT_TIMEOUT_MS, type Auditor } from '#cli/maintenance/advisory.ts'
import { exec } from '#cli/processes/process.ts'

const NO_FIX = '<0.0.0'

const ReportSchema = z.object({
  advisories: z.record(
    z.string(),
    z.object({
      module_name: z.string(),
      severity: AdvisorySchema.shape.severity,
      title: z.string(),
      url: z.string(),
      patched_versions: z.string().nullish(),
      findings: z.array(z.object({ paths: z.array(z.string()) })),
    }),
  ),
})

export const pnpmAuditor: Auditor = {
  lockfile: 'pnpm-lock.yaml',
  audit: async ({ cwd, env }) => {
    // Warning: without the flag, pnpm audits the workspace of a parent folder instead of this lockfile.
    const own = existsSync(join(cwd, 'pnpm-workspace.yaml')) ? [] : ['--ignore-workspace']
    const { stdout, stderr } = await exec('pnpm', {
      args: ['audit', '--prod', '--json', ...own],
      cwd,
      env,
      timeout: AUDIT_TIMEOUT_MS,
    })
    // Warning: the audit exits 1 when it finds an advisory: only its output tells a failure apart.
    const { advisories } = parseJson(ReportSchema, {
      text: stdout,
      file: `the answer of pnpm audit (${stderr.trim() || 'no error output'})`,
    })
    return Object.values(advisories).map(({ module_name, severity, title, url, patched_versions, findings }) => ({
      package: module_name,
      severity,
      title,
      url,
      ...(patched_versions && patched_versions !== NO_FIX && { fix: `${module_name} ${patched_versions}` }),
      broughtBy: [...new Set(findings.flatMap(({ paths }) => paths).flatMap((path) => path.split('>').slice(1, 2)))],
    }))
  },
}
