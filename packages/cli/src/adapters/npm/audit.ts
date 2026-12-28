import { parseJson } from '@bernard/contracts/json'
import { z } from 'zod'
import { type Advisory, AdvisorySchema, AUDIT_TIMEOUT_MS, type Auditor } from '#cli/maintenance/advisory.ts'
import { exec } from '#cli/processes/process.ts'

const VulnerabilitySchema = z.object({
  name: z.string(),
  isDirect: z.boolean(),
  via: z.array(
    z.union([
      z.string(),
      z.object({ title: z.string(), url: z.string(), severity: AdvisorySchema.shape.severity, range: z.string() }),
    ]),
  ),
  effects: z.array(z.string()),
  fixAvailable: z.union([
    z.boolean(),
    z.object({ name: z.string(), version: z.string(), isSemVerMajor: z.boolean().optional() }),
  ]),
})
type Vulnerability = z.infer<typeof VulnerabilitySchema>

const ReportSchema = z.object({ vulnerabilities: z.record(z.string(), VulnerabilitySchema) })

export const npmAuditor: Auditor = {
  lockfile: 'package-lock.json',
  audit: async ({ cwd, env }) => {
    const { stdout, stderr } = await exec('npm', {
      args: ['audit', '--omit=dev', '--json'],
      cwd,
      env,
      timeout: AUDIT_TIMEOUT_MS,
    })
    // Warning: the audit exits 1 when it finds an advisory: only its output tells a failure apart.
    const { vulnerabilities } = parseJson(ReportSchema, {
      text: stdout,
      file: `the answer of npm audit (${stderr.trim() || 'no error output'})`,
    })
    return Object.values(vulnerabilities).flatMap((vulnerability) => advisoriesOf(vulnerability, vulnerabilities))
  },
}

function advisoriesOf(vulnerability: Vulnerability, all: Record<string, Vulnerability>): Advisory[] {
  const fix = fixOf(vulnerability)
  const broughtBy = directDependents(vulnerability, all)
  return vulnerability.via.flatMap((via) =>
    typeof via === 'string'
      ? []
      : [
          {
            package: vulnerability.name,
            severity: via.severity,
            title: via.title,
            url: via.url,
            ...(fix !== undefined && { fix }),
            broughtBy,
          },
        ],
  )
}

function fixOf({ name, fixAvailable }: Vulnerability): string | undefined {
  if (typeof fixAvailable === 'boolean') {
    return fixAvailable ? `${name}, within the ranges the manifest declares` : undefined
  }
  return `${fixAvailable.name} ${fixAvailable.version}${fixAvailable.isSemVerMajor ? ' (major)' : ''}`
}

function directDependents(vulnerability: Vulnerability, all: Record<string, Vulnerability>): string[] {
  const seen = new Set<Vulnerability>()
  const queue = [vulnerability]
  for (const next of queue) {
    if (!seen.has(next)) {
      seen.add(next)
      queue.push(...next.effects.flatMap((name) => all[name] ?? []))
    }
  }
  return [...seen].filter(({ isDirect }) => isDirect).map(({ name }) => name)
}
