import { join } from 'node:path'
import { readEnv } from '@bernard/contracts/env'
import { STEP_ENV, writeAnswer } from '#cli/commands/factory/step-io.ts'
import type { Cli } from '#cli/commands/line/cli.ts'
import { usage } from '#cli/commands/line/usage.ts'
import { loadConfig } from '#cli/config.ts'
import { type Concluded, type DeliveryOptions, optionsOf } from '#cli/delivery/delivery.ts'
import { merge } from '#cli/delivery/merge.ts'
import { pull } from '#cli/delivery/pull.ts'
import { readyForReview } from '#cli/delivery/ready-for-review.ts'

type Delivery = (options: DeliveryOptions) => Promise<Concluded>

async function printFailedLog({ cwd, wiring }: Cli, link: string) {
  const config = await loadConfig(join(cwd, '.factory'))
  const forge = wiring.createForge(config.adapters.forge, { cwd, env: process.env })
  const log = await forge.failedLogs(link).catch((error: unknown) => {
    console.error(`✗ the log of ${link} cannot be read: ${error instanceof Error ? error.message.trim() : error}`)
    process.exit(1)
  })
  process.stdout.write(log)
}

async function runDelivery(cli: Cli, { command, deliver }: { command: string; deliver: Delivery }) {
  const { values, cwd, wiring } = cli
  const link = values['failed-log']
  if (link !== undefined) {
    return printFailedLog(cli, link)
  }
  const requestFile =
    readEnv(STEP_ENV, process.env).request ??
    usage(`bernard ${command} runs as a command step: $BERNARD_REQUEST is not set`)
  const config = await loadConfig(join(cwd, '.factory'))
  const options = optionsOf(requestFile, {
    cwd,
    forge: wiring.createForge(config.adapters.forge, { cwd, env: process.env }),
    waitForPushChecks: config.adapters.forge.waitForPushChecks,
    env: process.env,
    features: config.paths.features,
    out: (line) => console.log(line),
    err: (line) => console.error(line),
  })
  const { code, answer } = await deliver(options)
  if (Object.keys(answer).length > 0) {
    writeAnswer(answer)
  }
  process.exit(code)
}

export const runMerge = (cli: Cli) => runDelivery(cli, { command: 'merge', deliver: merge })

export const runPull = (cli: Cli) => runDelivery(cli, { command: 'pull', deliver: pull })

export const runReadyForReview = (cli: Cli) =>
  runDelivery(cli, { command: 'ready-for-review', deliver: readyForReview })
