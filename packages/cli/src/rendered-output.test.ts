import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { sync } from './sync/sync.ts'

function write(root: string, files: Record<string, string>) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
  }
}

const CONFIG_MODULE = fileURLToPath(new URL('../../contracts/src/config.ts', import.meta.url))

const config = (fields = '') =>
  `export default { harness: 'claude-code', project: { name: 'Acme' }, adapters: { forge: { type: 'github' } }${fields && `, ${fields}`} }\n`

const pipelinesOf = (pipelines: string, fields = '') =>
  `import { z } from '${CONFIG_MODULE}'\nexport default { pipelines: ${pipelines}${fields && `, ${fields}`} }\n`

const graphOf = (review: string, fields = '') =>
  pipelinesOf(
    `{ main: { delivery: { graphs: { ticket: { start: 'review', steps: { review: ${review}, report: { prompt: 'Report.', onPass: 'DONE' } } } } } } }`,
    fields,
  )

const HANDOFF = `handoffs: { verdict: { verdict: z.enum(['approved', 'changes']) } }`

const GRAPH = graphOf(`{ prompt: 'Review.', onPass: 'report', handoff: 'verdict' }`, HANDOFF)

const BARE_GRAPH = graphOf(`{ prompt: 'Review.', onPass: 'report' }`)

const PLAIN = config()

function setup(text = PLAIN, pipelines = GRAPH) {
  const cwd = mkdtempSync(join(tmpdir(), 'factory-project-'))
  write(cwd, { '.factory/factory.config.ts': text, '.factory/pipelines.ts': pipelines })
  return { cwd }
}

describe('sync', () => {
  describe('handoffs', () => {
    const warning =
      'step `review` answers with the default `{ summary }`: no handoff is named `review`, and the next steps get only prose'

    it('warns per step that has no handoff of its name and names none', async () => {
      const { cwd } = setup(
        PLAIN,
        pipelinesOf(
          `{ main: { delivery: { graphs: { ticket: { start: 'review', steps: { review: { prompt: 'Review.', onPass: 'again' }, again: { prompt: 'Review again.', onPass: 'report' }, report: { prompt: 'Report.', onPass: 'DONE' } } } } } } }`,
        ),
      )
      expect((await sync({ cwd })).warnings).toEqual([
        warning,
        'step `again` answers with the default `{ summary }`: no handoff is named `again`, and the next steps get only prose',
      ])
    })

    it('is silenced by a handoff the step names, or one of its own name', async () => {
      const unnamed = setup(PLAIN, BARE_GRAPH)
      expect((await sync(unnamed)).warnings).toEqual([warning])
      expect((await sync(setup())).warnings).toEqual([])
      expect(
        (
          await sync(
            setup(
              PLAIN,
              graphOf(`{ prompt: 'Review.', onPass: 'report' }`, `handoffs: { review: { verdict: z.string() } }`),
            ),
          )
        ).warnings,
      ).toEqual([])
    })

    it('gives a step the core handoff it names', async () => {
      const { cwd } = setup(
        PLAIN,
        pipelinesOf(
          `{ main: { delivery: { graphs: { ticket: { start: 'check', steps: { check: { prompt: 'Check.', onPass: 'report', handoff: 'validate' }, report: { prompt: 'Report.', onPass: 'DONE' } } } } } } }`,
        ),
      )
      expect((await sync({ cwd })).warnings).toEqual([])
    })

    it('fails on a step that names a handoff that does not exist', async () => {
      const { cwd } = setup(PLAIN, graphOf(`{ prompt: 'Review.', onPass: 'report', handoff: 'verdcit' }`))
      await expect(sync({ cwd })).rejects.toThrow('"verdcit" is not a handoff')
    })

    it('fails on a scope declared for a step that does not exist', async () => {
      const { cwd } = setup(
        PLAIN,
        pipelinesOf(
          `{ main: { scopes: { reveiw: { write: ['src/**'] } }, delivery: { graphs: { ticket: { start: 'review', steps: { review: { prompt: 'Review.', onPass: 'report' }, report: { prompt: 'Report.', onPass: 'DONE' } } } } } } }`,
        ),
      )
      await expect(sync({ cwd })).rejects.toThrow('"reveiw" is not a step of this pipeline')
    })

    it('fails on a core field declared again', async () => {
      const { cwd } = setup(
        PLAIN,
        pipelinesOf(
          `{ main: { delivery: { graphs: { ticket: { start: 'validate', steps: { validate: { prompt: 'Validate.', onPass: 'report', handoff: 'validate' }, report: { prompt: 'Report.', onPass: 'DONE' } } } } } } }`,
          `handoffs: { validate: { checks: z.unknown() } }`,
        ),
      )
      await expect(sync({ cwd })).rejects.toThrow('handoffs.validate.checks')
    })
  })
})
