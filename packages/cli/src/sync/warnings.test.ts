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

const skill = (name: string, { body, frontmatter = '' }: { body: string; frontmatter?: string }) =>
  `---\nname: ${name}\ndescription: Does ${name}.\n${frontmatter}---\n\n${body}\n`

const stepSkill = (name: string, body: string) => skill(name, { body, frontmatter: 'disable-model-invocation: true\n' })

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
  const coreDir = mkdtempSync(join(tmpdir(), 'factory-core-'))
  const cwd = mkdtempSync(join(tmpdir(), 'factory-project-'))
  write(coreDir, {
    'skills/review/SKILL.md': stepSkill('review', 'Review {{project.name}}.'),
    'skills/drafting/SKILL.md': skill('drafting', { body: 'Drafting.' }),
    'skills/optimise/SKILL.md': stepSkill('optimise', 'Optimise.'),
    'skills/app-hygiene/SKILL.md': stepSkill('app-hygiene', 'Read the app.'),
    'skills/test-hygiene/SKILL.md': stepSkill('test-hygiene', 'Read the tests.'),
    'skills/maintenance-tickets/SKILL.md': stepSkill('maintenance-tickets', 'Scan.'),
    'skills/upgrade-dependencies/SKILL.md': stepSkill('upgrade-dependencies', 'Scan.'),
    'skills/address-comments/SKILL.md': stepSkill('address-comments', 'Scan.'),
    'skills/improve-app/SKILL.md': stepSkill('improve-app', 'Scan.'),
    'skills/improve-tests/SKILL.md': stepSkill('improve-tests', 'Scan.'),
    'skills/implement/SKILL.md': stepSkill('implement', 'Implement.'),
    'skills/code-review/SKILL.md': stepSkill('code-review', 'Code-review.'),
    'skills/apply-review/SKILL.md': stepSkill('apply-review', 'Apply-review.'),
    'skills/prepare/SKILL.md': stepSkill('prepare', 'Prepare.'),
    'skills/ci-fix/SKILL.md': stepSkill('ci-fix', 'Ci-fix.'),
    'skills/report/SKILL.md': stepSkill('report', 'Report.'),
    'skills/research/SKILL.md': skill('research', { body: 'Analyse.' }),
    'skills/spec/SKILL.md': skill('spec', { body: 'Write the spec.' }),
    'skills/tickets/SKILL.md': skill('tickets', { body: 'Cut the tickets.' }),
  })
  write(cwd, { '.factory/factory.config.ts': text, '.factory/pipelines.ts': pipelines })
  return { coreDir, cwd }
}

/** The skills the core's default graph runs, for a project that writes no graph. */
function writeDefaultGraphSkills(coreDir: string) {
  write(
    coreDir,
    Object.fromEntries(
      ['implement', 'validate', 'code-review', 'apply-review', 'prepare', 'ci-fix', 'report'].map((name) => [
        `skills/${name}/SKILL.md`,
        stepSkill(name, `Run ${name}.`),
      ]),
    ),
  )
}

describe('sync', () => {
  it('warns when the core changes an item the overlay overrides', async () => {
    const { coreDir, cwd } = setup(
      config(`overrides: [{ kind: 'skill', name: 'review', reason: 'Our own review flow' }]`),
    )
    write(cwd, { '.factory/skills/review/SKILL.md': stepSkill('review', 'Project review.') })
    expect((await sync({ cwd, coreDir })).warnings).toEqual([])
    write(coreDir, { 'skills/review/SKILL.md': stepSkill('review', 'Core review, improved.') })
    expect((await sync({ cwd, coreDir })).warnings).toEqual([
      'the core changed skill "review" since the last sync: review your override',
    ])
  })

  it('warns when the core changes its default delivery graph under a project that wrote its own', async () => {
    const { coreDir, cwd } = setup()
    await sync({ cwd, coreDir })
    const lockPath = join(cwd, '.factory/factory.lock.json')
    const lock = JSON.parse(readFileSync(lockPath, 'utf8'))
    writeFileSync(lockPath, JSON.stringify({ ...lock, defaultDelivery: 'an older graph' }))
    expect((await sync({ cwd, coreDir })).warnings).toEqual([
      'the core changed its default delivery graph since the last sync: review the delivery of your pipelines',
    ])
    expect((await sync({ cwd, coreDir })).warnings).toEqual([])
  })

  it('does not warn of a changed default delivery graph under a project that wrote none', async () => {
    const { coreDir, cwd } = setup(
      config(),
      pipelinesOf(`{ main: {} }`, `handoffs: { implement: { verdict: z.string() } }`),
    )
    writeDefaultGraphSkills(coreDir)
    await sync({ cwd, coreDir })
    const lockPath = join(cwd, '.factory/factory.lock.json')
    const lock = JSON.parse(readFileSync(lockPath, 'utf8'))
    writeFileSync(lockPath, JSON.stringify({ ...lock, defaultDelivery: 'an older graph' }))
    expect((await sync({ cwd, coreDir })).warnings).toEqual([])
  })

  it('warns once of a changed default delivery graph when one pipeline of two wrote its own', async () => {
    const own = `{ delivery: { graphs: { ticket: { start: 'review', steps: { review: { prompt: 'Review.', onPass: 'report', handoff: 'verdict' }, report: { prompt: 'Report.', onPass: 'DONE' } } } } } }`
    const { coreDir, cwd } = setup(config(), pipelinesOf(`{ plain: {}, own: ${own} }`, HANDOFF))
    writeDefaultGraphSkills(coreDir)
    await sync({ cwd, coreDir })
    const lockPath = join(cwd, '.factory/factory.lock.json')
    const lock = JSON.parse(readFileSync(lockPath, 'utf8'))
    writeFileSync(lockPath, JSON.stringify({ ...lock, defaultDelivery: 'an older graph' }))
    expect((await sync({ cwd, coreDir })).warnings).toEqual([
      'the core changed its default delivery graph since the last sync: review the delivery of your pipelines',
    ])
  })
})
