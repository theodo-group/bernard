import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolvePipeline } from '@bernard/contracts/config'
import type { Pipeline } from '@bernard/contracts/pipeline'
import { inScope } from '@bernard/orchestrator/write-scope'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadTeamConfig } from '#cli/config.ts'
import { pipelinePage } from '#cli/pipeline.ts'

const REPO = fileURLToPath(new URL('../../..', import.meta.url))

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
    expect(page).toContain('| `plan` | 2 failures | `proposed-adrs` | `plan` | `BLOCK` |')
    expect(page).toContain(
      '| `proposed-adrs`, runs a command | 10 failures | `tickets` | `proposed-adrs`, adr-proposed: `adr-review` | `BLOCK` |',
    )
    expect(page).toContain('| `adr-review` | gate, block | `adr-sync--pull` | changes: `plan` | |')
    expect(page).toContain('| `accept-adrs`, runs a command | 2 failures | `tickets` | `accept-adrs` | `BLOCK` |')
    expect(page.split('\n')).toEqual(
      expect.arrayContaining([
        '  feature_plan --> feature_proposed_adrs : passed',
        '  feature_proposed_adrs --> feature_tickets : passed',
        '  feature_proposed_adrs --> feature_adr_review : adr-proposed',
        '  feature_adr_review --> feature_adr_sync__pull : gate.approved',
        '  feature_adr_review --> feature_plan : gate.changesRequested',
        '  feature_adr_sync__pull --> feature_accept_adrs : passed',
        '  feature_accept_adrs --> feature_tickets : passed',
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
