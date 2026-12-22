import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { sync } from './sync.ts'

function write(root: string, files: Record<string, string>) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
  }
}

const CONFIG_MODULE = fileURLToPath(new URL('../../../contracts/src/config.ts', import.meta.url))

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

function setup(text = config(), pipelines = GRAPH) {
  const cwd = mkdtempSync(join(tmpdir(), 'factory-project-'))
  write(cwd, { '.factory/factory.config.ts': text, '.factory/pipelines.ts': pipelines })
  return { cwd }
}

describe('sync', () => {
  it('warns when the core changes its default delivery graph under a project that wrote its own', async () => {
    const { cwd } = setup()
    await sync({ cwd })
    const lockPath = join(cwd, '.factory/factory.lock.json')
    const lock = JSON.parse(readFileSync(lockPath, 'utf8'))
    writeFileSync(lockPath, JSON.stringify({ ...lock, defaultDelivery: 'an older graph' }))
    expect((await sync({ cwd })).warnings).toEqual([
      'the core changed its default delivery graph since the last sync: review the delivery of your pipelines',
    ])
    expect((await sync({ cwd })).warnings).toEqual([])
  })

  it('does not warn of a changed default delivery graph under a project that wrote none', async () => {
    const { cwd } = setup(config(), pipelinesOf(`{ main: {} }`, `handoffs: { implement: { verdict: z.string() } }`))
    await sync({ cwd })
    const lockPath = join(cwd, '.factory/factory.lock.json')
    const lock = JSON.parse(readFileSync(lockPath, 'utf8'))
    writeFileSync(lockPath, JSON.stringify({ ...lock, defaultDelivery: 'an older graph' }))
    expect((await sync({ cwd })).warnings).toEqual([])
  })

  it('warns once of a changed default delivery graph when one pipeline of two wrote its own', async () => {
    const own = `{ delivery: { graphs: { ticket: { start: 'review', steps: { review: { prompt: 'Review.', onPass: 'report', handoff: 'verdict' }, report: { prompt: 'Report.', onPass: 'DONE' } } } } } }`
    const { cwd } = setup(config(), pipelinesOf(`{ plain: {}, own: ${own} }`, HANDOFF))
    await sync({ cwd })
    const lockPath = join(cwd, '.factory/factory.lock.json')
    const lock = JSON.parse(readFileSync(lockPath, 'utf8'))
    writeFileSync(lockPath, JSON.stringify({ ...lock, defaultDelivery: 'an older graph' }))
    expect((await sync({ cwd })).warnings).toEqual([
      'the core changed its default delivery graph since the last sync: review the delivery of your pipelines',
    ])
  })
})
