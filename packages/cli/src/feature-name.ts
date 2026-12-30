import { join } from 'node:path'
import type { FactoryConfig } from '@bernard/contracts/config'
import { FeatureName } from '@bernard/contracts/ids'
import { FeatureHeldError, holderOf, lockOf, takeFeature } from '#cli/processes/lock.ts'
import type { CreateRecordReads, RecordReads } from '#cli/records/port.ts'
import { featureTaken } from '#cli/records/records.ts'
import { runSessionDriver } from '#cli/run/session.ts'
import type { CreateRunHost } from '#cli/runners/run-host.ts'

async function generatedNameTaken(
  {
    records,
    config,
    root,
    env,
    createRunHost,
  }: {
    records: Pick<RecordReads, 'read' | 'tickets'>
    config: FactoryConfig
    root: string
    env: Record<string, string | undefined>
    createRunHost: CreateRunHost
  },
  feature: FeatureName,
): Promise<boolean> {
  return (
    holderOf(lockOf({ root, scratch: config.paths.scratch }, feature)) !== undefined ||
    (await featureTaken(records, feature)) ||
    (await runSessionDriver(feature, { root, config, env, createRunHost })) !== undefined
  )
}

export async function generatedFeature(
  pipeline: string,
  { now, taken }: { now: () => Date; taken: (feature: FeatureName) => Promise<boolean> },
): Promise<FeatureName> {
  const base = `${pipeline}-${now().toISOString().slice(0, 10)}`
  for (let suffix = 1; ; suffix++) {
    const feature = FeatureName.parse(suffix === 1 ? base : `${base}-${suffix}`)
    if (!(await taken(feature))) {
      return feature
    }
  }
}

export function reserveName(
  { root, scratch }: { root: string; scratch: string },
  feature: FeatureName,
): (() => void) | undefined {
  try {
    return takeFeature(join(root, scratch, 'names', `${feature}.lock`), {
      refused: ({ pid }) => `process ${pid} launches feature ${feature}`,
    })
  } catch (error) {
    if (error instanceof FeatureHeldError) {
      return undefined
    }
    throw error
  }
}

export async function freeGeneratedFeature(
  config: FactoryConfig,
  {
    pipeline,
    root,
    env,
    createRecordReads,
    createRunHost,
    now,
    alsoTaken = () => false,
    reserve = () => () => undefined,
  }: {
    pipeline: string
    root: string
    env: Record<string, string | undefined>
    createRecordReads: CreateRecordReads
    createRunHost: CreateRunHost
    now: () => Date
    alsoTaken?: (feature: FeatureName) => boolean
    reserve?: (feature: FeatureName) => (() => void) | undefined
  },
): Promise<FeatureName> {
  const records = createRecordReads(config.adapters.records, {
    root,
    scratch: config.paths.scratch,
    features: config.paths.features,
    env,
  })
  try {
    return await generatedFeature(pipeline, {
      now,
      taken: async (feature) => {
        if (alsoTaken(feature)) {
          return true
        }
        // Warning: reserved before it is checked: checked first, a launch that ends in between would free it unseen.
        const release = reserve(feature)
        if (release === undefined) {
          return true
        }
        const taken = await generatedNameTaken({ records, config, root, env, createRunHost }, feature)
        if (taken) {
          release()
        }
        return taken
      },
    })
  } finally {
    await records.close()
  }
}
