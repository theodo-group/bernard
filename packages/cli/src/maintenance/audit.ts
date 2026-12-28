import { basename, dirname, join } from 'node:path'
import { parseJson } from '@bernard/contracts/json'
import { z } from 'zod'
import { messageOf } from '#cli/errors.ts'
import { exec } from '#cli/processes/process.ts'
import { redactUserinfo } from '#cli/secrets.ts'
import { AdvisorySchema, AUDIT_TIMEOUT_MS, type Auditor, type FoundAdvisory } from './advisory.ts'

export type NotAudited = { what: string; reason: string }

export type Audit = { advisories: FoundAdvisory[]; notAudited: NotAudited[] }

export async function audit({
  cwd,
  env,
  command,
  files,
  auditors,
}: {
  cwd: string
  env: Record<string, string | undefined>
  command: string | undefined
  files: string[]
  auditors: readonly Auditor[]
}): Promise<Audit> {
  if (command !== undefined) {
    return attempt(command, () => customAudit(command, { cwd, env }))
  }
  const found = files.flatMap((lockfile) =>
    auditors.filter((auditor) => auditor.lockfile === basename(lockfile)).map((auditor) => ({ lockfile, auditor })),
  )
  if (found.length === 0) {
    const known = auditors.map(({ lockfile }) => lockfile).join(' or ')
    return {
      advisories: [],
      notAudited: [
        { what: 'the dependencies', reason: `no ${known} to audit, and no maintenance.audit in the config` },
      ],
    }
  }
  const audits = await Promise.all(
    found.map(({ lockfile, auditor }) =>
      attempt(lockfile, async () => {
        const advisories = await auditor.audit({ cwd: join(cwd, dirname(lockfile)), env })
        return advisories.map((advisory) => ({ ...advisory, lockfile }))
      }),
    ),
  )
  return {
    advisories: audits.flatMap(({ advisories }) => advisories),
    notAudited: audits.flatMap(({ notAudited }) => notAudited),
  }
}

async function attempt(what: string, run: () => Promise<FoundAdvisory[]>): Promise<Audit> {
  try {
    return { advisories: await run(), notAudited: [] }
  } catch (error) {
    // Warning: an audit that cannot run must not stop the other kinds of upkeep, nor read as a clean one.
    return { advisories: [], notAudited: [{ what, reason: redactUserinfo(messageOf(error)) }] }
  }
}

async function customAudit(
  command: string,
  { cwd, env }: { cwd: string; env: Record<string, string | undefined> },
): Promise<FoundAdvisory[]> {
  const { code, stdout, stderr } = await exec('bash', { args: ['-c', command], cwd, env, timeout: AUDIT_TIMEOUT_MS })
  if (code !== 0) {
    throw new Error(`it exited ${code}: ${stderr.trim()}`)
  }
  return parseJson(z.array(AdvisorySchema), { text: stdout, file: 'the answer of maintenance.audit' })
}
