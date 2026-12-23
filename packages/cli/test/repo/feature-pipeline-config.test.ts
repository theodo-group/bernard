import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolvePipeline } from '@bernard/contracts/config'
import type { Pipeline } from '@bernard/contracts/pipeline/pipeline'
import { inScope } from '@bernard/orchestrator/session/write-scope'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadTeamConfig } from '#cli/config.ts'
import { pipelinePage } from '#cli/overlay/pipeline.ts'

const REPO = fileURLToPath(new URL('../../../..', import.meta.url))

const DOCS_BUT_ADRS = [
  ...readdirSync(`${REPO}/docs`, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== 'adr')
    .map(({ name }) => `docs/${name}/a/file.md`),
  'docs/idr/delivery.md',
  'docs/getting-started.md',
]

describe("this repo's feature pipeline", () => {
  let feature: Pipeline
  let page: string

  beforeAll(async () => {
    const resolved = resolvePipeline(await loadTeamConfig(`${REPO}/.factory`), 'feature')
    if ('error' in resolved) {
      throw new Error(resolved.error)
    }
    feature = resolved.pipeline
    page = (await pipelinePage({ cwd: REPO, pipeline: 'feature' })).page
  })

  it('draws the ADR review detour between plan and tickets', () => {
    expect(page).toContain('| `plan` | 2 failures | `adr--proposed` | `plan` | `BLOCK` |')
    expect(page).toContain(
      '| `adr--proposed` (segment `adr`), runs a command | 10 failures | `tickets` | `adr--proposed`, adr-proposed: `adr--review` | `BLOCK` |',
    )
    expect(page).toContain('| `adr--review` (segment `adr`) | gate, block | `adr--pull` | changes: `plan` | |')
    expect(page).toContain(
      '| `adr--accept` (segment `adr`), runs a command | 2 failures | `tickets` | `adr--accept` | `BLOCK` |',
    )
    expect(page.split('\n')).toEqual(
      expect.arrayContaining([
        '  feature_plan --> feature_adr__proposed : passed',
        '  feature_adr__proposed --> feature_tickets : passed',
        '  feature_adr__proposed --> feature_adr__review : adr-proposed',
        '  feature_adr__review --> feature_adr__pull : gate.approved',
        '  feature_adr__review --> feature_plan : gate.changesRequested',
        '  feature_adr__pull --> feature_adr__accept : passed',
        '  feature_adr__accept --> feature_tickets : passed',
      ]),
    )
  })

  describe.each(['implement', 'apply-review', 'write', 'config'])('the write scope of %s', (step) => {
    const scope = () => feature.scopes[step]?.write ?? []

    it('leaves out the ADRs, which only plan writes', () => {
      expect(scope().filter((glob) => inScope('docs/adr/0078-pay-by-card.md', glob))).toEqual([])
    })

    it.each(DOCS_BUT_ADRS)('covers %s', (path) => {
      expect(scope().some((glob) => inScope(path, glob))).toBe(true)
    })
  })
})
