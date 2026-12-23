import { type FeatureName, TicketId } from '@bernard/contracts/ids'
import { block } from '#cli/answers/block.ts'
import { ask, interactive } from '#cli/terminal/pick.ts'
import type { Cli } from './cli.ts'
import { usage } from './usage.ts'

export async function runBlock(
  { values: { reason, ticket: givenTicket, yes }, cwd, cwdFlags, wiring }: Cli,
  feature: FeatureName | undefined,
) {
  if (feature === undefined) {
    usage('bernard block needs a feature')
  }
  if (reason === undefined || reason.trim() === '') {
    usage('bernard block needs --reason, the why of the block')
  }
  const ticket = givenTicket === undefined ? undefined : TicketId.parse(givenTicket)
  const blocked = await block({
    cwd,
    feature,
    reason,
    ticket,
    resumeFlags: cwdFlags,
    yes,
    ask: interactive() ? ask : undefined,
    env: process.env,
    adapterEnvs: wiring.adapterEnvs,
    createRunner: wiring.createRunner,
    createRecords: wiring.createRecords,
    createTelemetry: wiring.createTelemetry,
    createTracker: wiring.createTracker,
    createRunHost: wiring.createRunHost,
    log: (line: string) => console.log(line),
  })
  console.log(
    `✓ ${blocked.ticket === undefined ? `feature ${blocked.feature}` : blocked.label} blocked: \`bernard status ${blocked.feature}\` shows it`,
  )
}
