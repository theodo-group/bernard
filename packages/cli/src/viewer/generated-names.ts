import { type FactoryConfig, resolvePipeline } from '@bernard/contracts/config'
import type { FeatureName } from '@bernard/contracts/ids'
import type { ActionResult } from '@bernard/viewer/shared/actions'
import { freeGeneratedFeature } from '#cli/feature-name.ts'
import type { CreateRecordReads } from '#cli/records/port.ts'
import type { CreateRunHost } from '#cli/runners/run-host.ts'

export interface GeneratedNames {
  launch: (
    request: { feature: FeatureName | undefined; pipeline: string | undefined; fresh: boolean | undefined },
    start: (feature: FeatureName) => Promise<ActionResult>,
  ) => Promise<ActionResult>
}

function pipelineToLaunch(
  config: FactoryConfig,
  { pipeline, fresh }: { pipeline: string | undefined; fresh: boolean | undefined },
): { name: string } | ActionResult {
  if (fresh) {
    return { refused: 'nothing to restart: starting from scratch needs the feature to restart', why: 'refused' }
  }
  const chosen = resolvePipeline(config, pipeline)
  if ('error' in chosen) {
    return { refused: chosen.error, why: 'refused' }
  }
  if (chosen.pipeline.feature !== 'generated') {
    return { refused: `pipeline ${chosen.name} needs a feature: name the feature to run`, why: 'refused' }
  }
  return { name: chosen.name }
}

// Warning: names are generated one at a time, and reserved until their launch is refused, so two launches of
// one generated pipeline never take the same name before either has a record or a lock.
export class NameReservations {
  private readonly reserved = new Set<FeatureName>()
  private naming: Promise<unknown> = Promise.resolve()

  has(name: FeatureName): boolean {
    return this.reserved.has(name)
  }

  release(name: FeatureName): void {
    this.reserved.delete(name)
  }

  reserve(generate: () => Promise<FeatureName>): Promise<FeatureName> {
    const named = this.naming.then(() => this.take(generate))
    this.naming = named.catch(() => undefined)
    return named
  }

  private async take(generate: () => Promise<FeatureName>): Promise<FeatureName> {
    const name = await generate()
    this.reserved.add(name)
    return name
  }
}

export function generatedNames(
  config: FactoryConfig,
  {
    root,
    createRecordReads,
    createRunHost,
    env,
    now = Date.now,
  }: {
    root: string
    createRecordReads: CreateRecordReads
    createRunHost: CreateRunHost
    env: Record<string, string | undefined>
    now?: () => number
  },
): GeneratedNames {
  const reservations = new NameReservations()
  const freeName = (pipeline: string) =>
    freeGeneratedFeature(config, {
      pipeline,
      root,
      env,
      createRecordReads,
      createRunHost,
      now: () => new Date(now()),
      alsoTaken: (name) => reservations.has(name),
    })

  return {
    launch: async ({ feature, pipeline, fresh }, start) => {
      if (feature !== undefined) {
        return start(feature)
      }
      const chosen = pipelineToLaunch(config, { pipeline, fresh })
      if (!('name' in chosen)) {
        return chosen
      }
      const generated = await reservations.reserve(() => freeName(chosen.name))
      try {
        const result = await start(generated)
        if ('refused' in result) {
          reservations.release(generated)
        }
        return result
      } catch (error) {
        reservations.release(generated)
        throw error
      }
    },
  }
}
