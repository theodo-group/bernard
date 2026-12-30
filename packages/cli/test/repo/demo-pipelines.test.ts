import { fileURLToPath } from 'node:url'
import { type FactoryConfig, resolvePipeline } from '@bernard/contracts/config'
import { endingOf } from '@bernard/contracts/pipeline/ending'
import { deliveryGraphs } from '@bernard/contracts/pipeline/pipeline'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadTeamConfig } from '#cli/config.ts'

const REPO = fileURLToPath(new URL('../../../..', import.meta.url))

describe("the demo app's pipelines", () => {
  let config: FactoryConfig

  beforeAll(async () => {
    config = await loadTeamConfig(`${REPO}/demo/app/.factory`)
  })

  it.each(['feature', 'bugfix'])('load %s, whose api graph ends on merge after its gate', (name) => {
    const resolved = resolvePipeline(config, name)
    if ('error' in resolved) {
      throw new Error(resolved.error)
    }
    const api = deliveryGraphs(resolved.pipeline.delivery).api
    expect(api && endingOf(api)).toBe('merge')
    expect(api?.steps['human-review']).toMatchObject({
      gate: true,
      onPass: 'merge--prepare',
      onChanges: 'implement',
    })
    expect(api?.steps['merge--land']).toMatchObject({ onPass: 'DONE' })
    expect(Object.keys(api?.steps ?? {}).filter((step) => step.startsWith('ready-for-review'))).toEqual([])
  })
})
