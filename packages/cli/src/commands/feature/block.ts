import { type FeatureName, TicketId } from '@bernard/contracts/ids'
import { block } from '#cli/answers/block.ts'
import type { Cli } from '#cli/commands/line/cli.ts'
import { usage } from '#cli/commands/line/usage.ts'
import { ask, interactive } from '#cli/terminal/pick.ts'

export async function runBlock({ values, cwd, cwdFlags, wiring }: Cli, feature: FeatureName | undefined) {
  const { reason } = values
  if (feature === undefined) {
    usage('bernard block needs a feature')
  }
  if (reason === undefined || reason.trim() === '') {
    usage('bernard block needs --reason, the why of the block')
  }
  const blocked = await block({
    cwd,
    feature,
    reason,
    ...(values.ticket !== undefined && { ticket: TicketId.parse(values.ticket) }),
    resumeFlags: cwdFlags,
    yes: values.yes,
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
    `✓ ${values.ticket === undefined ? `feature ${blocked}` : `ticket ${values.ticket}`} blocked: \`bernard status ${blocked}\` shows it`,
  )
}
