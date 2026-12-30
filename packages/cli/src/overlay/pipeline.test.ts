import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it } from 'vitest'
import { pipelinePage } from './pipeline.ts'

describe('pipeline', () => {
  it('writes the page in a folder that does not exist yet', async () => {
    const cwd = tempFolder('factory-project-')
    const { page } = await pipelinePage({ cwd, useDefault: true, out: 'docs/pipeline.md' })
    expect(readFileSync(join(cwd, 'docs/pipeline.md'), 'utf8')).toBe(page)
  })

  it('opens with what the page gets you and the drawing it is given', async () => {
    const cwd = tempFolder('factory-project-')
    const { page } = await pipelinePage({ cwd, useDefault: true, drawing: '![alt](assets/run.svg)' })
    const [, , opening, drawing, next] = page.split('\n\n')
    expect(opening).toContain('A pipeline is the route a feature takes from its first step to its ending.')
    expect(drawing).toBe('![alt](assets/run.svg)')
    expect(next).toContain('A project declares')
  })

  it('draws nothing above the introduction when given no drawing', async () => {
    const cwd = tempFolder('factory-project-')
    const { page } = await pipelinePage({ cwd, useDefault: true })
    expect(page.split('\n\n')[3]).toContain('A project declares')
  })

  it('gives the words of the command line for every event a human sends', async () => {
    const { page } = await pipelinePage({ cwd: tempFolder('factory-project-'), useDefault: true })
    const rows = page.split('## Events')[1] ?? ''

    expect(rows).toContain('| `block` |')
    expect(rows).toContain('`bernard block <feature> --reason <why> [-t <id>]`')
    expect(rows).toContain('`bernard run <feature> -t <id> --fresh`')
  })

  describe('with several pipelines', () => {
    function project() {
      const cwd = tempFolder('factory-project-')
      mkdirSync(join(cwd, '.factory'))
      const shaped = `delivery: { graphs: { ticket: { start: 'implement', steps: { implement: { prompt: 'Implement.', onPass: 'report' }, report: { prompt: 'Report.', onPass: 'DONE' } } } } }`
      writeFileSync(
        join(cwd, '.factory/factory.config.ts'),
        `export default { harness: 'claude-code', project: { name: 'Acme' }, adapters: { forge: { type: 'github' } } }\n`,
      )
      writeFileSync(
        join(cwd, '.factory/pipelines.ts'),
        `export default { pipelines: { feature: { ${shaped} }, bugfix: { upstream: { start: 'triage', steps: { triage: { prompt: 'Triage.', onPass: 'tickets' }, tickets: { prompt: 'Cut the tickets.', onPass: 'DELIVER' } } }, ${shaped} } } }\n`,
      )
      return cwd
    }

    it('draws each pipeline under its own heading', async () => {
      const { page } = await pipelinePage({ cwd: project() })
      expect(page.match(/^## `.*`$/gm)).toEqual([
        '## `feature`',
        '## `bugfix`',
        '## `optimise`',
        '## `maintenance`',
        '## `dry-run`',
      ])
      expect(page).toContain('A feature goes through `triage` → `tickets`')
    })

    it('draws only the pipeline --pipeline names', async () => {
      const { page } = await pipelinePage({ cwd: project(), pipeline: 'bugfix' })
      expect(page.match(/^## `.*`$/gm)).toEqual(['## `bugfix`'])
    })

    it('refuses a pipeline that is not declared, listing them', async () => {
      await expect(pipelinePage({ cwd: project(), pipeline: 'nope' })).rejects.toThrow(
        'the declared pipelines are "feature", "bugfix"',
      )
    })
  })
})
