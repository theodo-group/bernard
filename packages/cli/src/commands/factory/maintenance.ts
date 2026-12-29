import { join, resolve } from 'node:path'
import { COMMAND_EXIT } from '@bernard/contracts/step/command-answer'
import type { Cli } from '#cli/commands/line/cli.ts'
import { loadConfig } from '#cli/config.ts'
import { ForgeError } from '#cli/forges/forge.ts'
import { writeHygieneTickets } from '#cli/maintenance/hygiene.ts'
import { maintenanceScope } from '#cli/maintenance/scope.ts'
import { RENDERED_FOLDERS } from '#cli/overlay/targets.ts'
import { redactUserinfo } from '#cli/secrets.ts'
import { requestOf, writeAnswer } from './step-io.ts'

export async function runMaintenanceScope({ cwd, wiring }: Cli) {
  const { feature, baseBranch } = requestOf({ command: 'maintenance scope', pipeline: 'maintenance' })
  const config = await loadConfig(join(cwd, '.factory'))
  const records = wiring.createRecordReads(config.adapters.records, {
    root: resolve(cwd),
    scratch: config.paths.scratch,
    features: config.paths.features,
    env: process.env,
  })
  try {
    const { scope, skipped } = await maintenanceScope({
      cwd,
      feature,
      base: baseBranch,
      records,
      forge: wiring.createForge(config.adapters.forge, { cwd, env: process.env }),
      auditors: wiring.auditors,
      maintenance: config.maintenance,
      protectedFiles: ['.factory/**', ...RENDERED_FOLDERS[config.teamHarness], `${config.paths.features}/**`],
      env: process.env,
    })
    for (const { feature: unreadable, reason } of skipped) {
      console.warn(`warning: skipped the record of ${unreadable}, which does not parse: ${reason}`)
    }
    for (const { what, reason } of scope.vulnerabilities.notAudited) {
      console.warn(`warning: did not audit ${what}: ${reason}`)
    }
    writeHygieneTickets(join(cwd, config.paths.features, feature, 'tickets'), scope.hygiene)
    writeAnswer({ handoff: scope })
    const { counts, hygiene } = scope
    console.log(
      `✓ since ${scope.since}: ${counts.vulnerabilities} vulnerabilities to fix, ${counts.reviewThreads} unresolved review thread(s), ${counts.appFiles} app file(s) and ${counts.testFiles} test file(s) to read in ${hygiene.length} ticket(s)`,
    )
  } catch (error) {
    if (!(error instanceof ForgeError)) {
      throw error
    }
    const message = `the forge could not list the unresolved review threads: ${redactUserinfo(error.message.trim())}`
    writeAnswer({ error: message })
    console.error(`blocked: ${message}`)
    process.exitCode = COMMAND_EXIT.blocked
  } finally {
    await records.close()
  }
}
