import { FeatureName } from '@bernard/contracts/ids'
import { runMerge, runPull, runReadyForReview } from '#cli/commands/delivery/delivery.ts'
import { runSync } from '#cli/commands/delivery/sync.ts'
import { runInit } from '#cli/commands/factory/init.ts'
import { runInterventionsExport } from '#cli/commands/factory/interventions.ts'
import { runMaintenanceScope } from '#cli/commands/factory/maintenance.ts'
import { runOptimiseDigest, runOptimiseStep } from '#cli/commands/factory/optimise.ts'
import { runPipeline } from '#cli/commands/factory/pipeline.ts'
import { runBlock } from '#cli/commands/feature/block.ts'
import { runFeature } from '#cli/commands/feature/feature.ts'
import { runSlots } from '#cli/commands/feature/slots.ts'
import { runAttach, runStatus } from '#cli/commands/feature/status.ts'
import { runView } from '#cli/commands/feature/view.ts'
import type { Cli } from '#cli/commands/line/cli.ts'
import type { CommandName } from '#cli/commands/line/command-catalogue.ts'

export type Dispatched = Exclude<CommandName, 'coder up' | 'review-bundle'>

type Handler = (cli: Cli, operands: { feature: FeatureName | undefined; operand: string | undefined }) => Promise<void>

const HANDLERS: Record<Dispatched, Handler> = {
  init: (cli) => runInit(cli),
  sync: (cli) => runSync(cli),
  pipeline: (cli) => runPipeline(cli),
  slots: (cli, { operand }) => runSlots(cli, operand),
  run: (cli, { feature }) => runFeature(cli, { command: 'run', given: feature }),
  resume: (cli, { feature }) => runFeature(cli, { command: 'resume', given: feature }),
  block: (cli, { feature }) => runBlock(cli, feature),
  attach: (cli, { feature }) => runAttach(cli, feature),
  status: (cli, { feature }) => runStatus(cli, feature),
  view: (cli) => runView(cli),
  merge: (cli) => runMerge(cli),
  pull: (cli) => runPull(cli),
  'ready-for-review': (cli) => runReadyForReview(cli),
  'interventions export': (cli) => runInterventionsExport(cli),
  'optimise digest': (cli) => runOptimiseDigest(cli),
  'optimise scope': (cli) => runOptimiseStep(cli, 'optimise scope'),
  'optimise tickets': (cli) => runOptimiseStep(cli, 'optimise tickets'),
  'maintenance scope': (cli) => runMaintenanceScope(cli),
}

export function isDispatched(command: string): command is Dispatched {
  return command in HANDLERS
}

export async function runCommand(
  cli: Cli,
  { command, operand }: { command: Dispatched; operand: string | undefined },
): Promise<void> {
  const feature = operand === undefined || command === 'slots' ? undefined : FeatureName.parse(operand)
  await HANDLERS[command](cli, { feature, operand })
}
