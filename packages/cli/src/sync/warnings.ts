import type { FactoryConfig } from '@bernard/contracts/config'
import { CORE_PIPELINE_NAMES } from '@bernard/contracts/core-pipelines'
import { PipelineSchema } from '@bernard/contracts/pipeline'
import type { Lock } from '#cli/factory-lock.ts'

const DEFAULT_PIPELINE = PipelineSchema.parse({})

export function syncWarnings(
  { config, previous }: { config: FactoryConfig; previous: Lock | undefined },
  { lock, undeclared }: { lock: Lock; undeclared: Set<string> },
): string[] {
  const warnings: string[] = [
    ...undeclared,
    ...Object.entries(lock.overrides)
      .filter(([key, hash]) => previous?.overrides[key] !== undefined && previous.overrides[key] !== hash)
      .map(([key]) => `the core changed ${key.replace(':', ' "')}" since the last sync: review your override`),
  ]
  const ownGraph = Object.entries(config.pipelines).some(
    ([name, pipeline]) =>
      !CORE_PIPELINE_NAMES.includes(name) &&
      JSON.stringify(pipeline.delivery.graphs) !== JSON.stringify(DEFAULT_PIPELINE.delivery.graphs),
  )
  if (ownGraph && previous?.defaultDelivery !== undefined && previous.defaultDelivery !== lock.defaultDelivery) {
    warnings.push(
      'the core changed its default delivery graph since the last sync: review the delivery of your pipelines',
    )
  }
  return warnings
}
