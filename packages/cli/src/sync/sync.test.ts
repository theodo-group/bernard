import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ConfigError } from '#cli/config.ts'
import { FACTORY_VERSION } from '#cli/package.ts'
import { OutdatedFactoryError, SyncConflictError, sync } from './sync.ts'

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

const BARE_GRAPH = graphOf(`{ prompt: 'Review.', onPass: 'report' }`)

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

/** Rewrites the project's lock as if that version of bernard had written it, and returns the lock. */
function lockedBy(cwd: string, version: string): string {
  const path = join(cwd, '.factory/factory.lock.json')
  const lock = `${JSON.stringify({ ...JSON.parse(readFileSync(path, 'utf8')), factoryVersion: version }, null, 2)}\n`
  writeFileSync(path, lock)
  return lock
}

describe('sync', () => {
  it('writes the harness files and a lock, after which check finds nothing to do', async () => {
    const { coreDir, cwd } = setup()
    const report = await sync({ cwd, coreDir })
    expect(report.written).toEqual([
      '.claude/skills/address-comments/SKILL.md',
      '.claude/skills/app-hygiene/SKILL.md',
      '.claude/skills/apply-review/SKILL.md',
      '.claude/skills/ci-fix/SKILL.md',
      '.claude/skills/code-review/SKILL.md',
      '.claude/skills/drafting/SKILL.md',
      '.claude/skills/implement/SKILL.md',
      '.claude/skills/improve-app/SKILL.md',
      '.claude/skills/improve-tests/SKILL.md',
      '.claude/skills/maintenance-tickets/SKILL.md',
      '.claude/skills/optimise/SKILL.md',
      '.claude/skills/prepare/SKILL.md',
      '.claude/skills/report/SKILL.md',
      '.claude/skills/research/SKILL.md',
      '.claude/skills/review/SKILL.md',
      '.claude/skills/spec/SKILL.md',
      '.claude/skills/test-hygiene/SKILL.md',
      '.claude/skills/tickets/SKILL.md',
      '.claude/skills/upgrade-dependencies/SKILL.md',
      '.claude/hooks/sync-factory.sh',
      '.claude/settings.json',
    ])
    expect(readFileSync(join(cwd, '.claude/skills/review/SKILL.md'), 'utf8')).toContain('Review Acme.')
    expect(JSON.parse(readFileSync(join(cwd, '.factory/factory.lock.json'), 'utf8')).harness).toBe('claude-code')
    expect((await sync({ cwd, coreDir, check: true })).problems).toEqual([])
  })

  it('never loads the local config, and writes the same files and lock with one', async () => {
    const { coreDir, cwd } = setup()
    write(coreDir, {
      'agents/review-tests.md': '---\nname: review-tests\ndescription: Reviews.\nmodel: deep\n---\n\nReview.\n',
    })
    await sync({ cwd, coreDir })
    const agent = readFileSync(join(cwd, '.claude/agents/review-tests.md'), 'utf8')
    const lock = readFileSync(join(cwd, '.factory/factory.lock.json'), 'utf8')
    write(cwd, { '.factory/factory.local.ts': `throw new Error('the local config was loaded')\n` })

    expect((await sync({ cwd, coreDir, check: true })).problems).toEqual([])
    await sync({ cwd, coreDir })

    expect(agent).toContain('model: opus')
    expect(readFileSync(join(cwd, '.claude/agents/review-tests.md'), 'utf8')).toBe(agent)
    expect(readFileSync(join(cwd, '.factory/factory.lock.json'), 'utf8')).toBe(lock)
  })

  it('reports a generated file edited by hand', async () => {
    const { coreDir, cwd } = setup()
    await sync({ cwd, coreDir })
    writeFileSync(join(cwd, '.claude/skills/review/SKILL.md'), 'hand edit')
    expect((await sync({ cwd, coreDir, check: true })).problems).toEqual([
      '.claude/skills/review/SKILL.md was edited by hand since the last sync',
    ])
  })

  it('reports a core file whose content changed since the last sync as out of date', async () => {
    const { coreDir, cwd } = setup()
    await sync({ cwd, coreDir })
    write(coreDir, { 'skills/drafting/SKILL.md': skill('drafting', { body: 'Drafting, improved.' }) })
    expect((await sync({ cwd, coreDir, check: true })).problems).toEqual([
      '.claude/skills/drafting/SKILL.md is out of date',
      '.factory/factory.lock.json is out of date',
    ])
    await sync({ cwd, coreDir })
    expect(readFileSync(join(cwd, '.claude/skills/drafting/SKILL.md'), 'utf8')).toContain('Drafting, improved.')
  })

  it('removes the files of an item the core no longer has', async () => {
    const { coreDir, cwd } = setup()
    await sync({ cwd, coreDir })
    rmSync(join(coreDir, 'skills/drafting'), { recursive: true })
    expect((await sync({ cwd, coreDir, check: true })).problems).toContain(
      '.claude/skills/drafting/SKILL.md is no longer generated',
    )
    expect((await sync({ cwd, coreDir })).deleted).toEqual(['.claude/skills/drafting/SKILL.md'])
    expect(existsSync(join(cwd, '.claude/skills/drafting'))).toBe(false)
  })

  it('refuses a lock entry that points outside the project, and leaves that file alone', async () => {
    const { coreDir, cwd } = setup()
    await sync({ cwd, coreDir })
    const outside = join(dirname(cwd), `${basename(cwd)}-outside.txt`)
    writeFileSync(outside, 'keep me')
    const lockPath = join(cwd, '.factory/factory.lock.json')
    const lock = JSON.parse(readFileSync(lockPath, 'utf8'))
    const hash = createHash('sha256').update('keep me').digest('hex')
    writeFileSync(lockPath, JSON.stringify({ ...lock, files: { ...lock.files, [`../${basename(outside)}`]: hash } }))
    await expect(sync({ cwd, coreDir })).rejects.toThrow('must be a relative path that stays inside its folder')
    expect(readFileSync(outside, 'utf8')).toBe('keep me')
    rmSync(outside)
  })

  it('refuses to overwrite a file the lock does not list, and writes nothing', async () => {
    const { coreDir, cwd } = setup()
    write(cwd, { '.claude/skills/review/SKILL.md': 'hand made' })
    const refusal = sync({ cwd, coreDir })
    await expect(refusal).rejects.toThrow(SyncConflictError)
    await expect(refusal).rejects.toThrow('.claude/skills/review/SKILL.md')
    expect(readFileSync(join(cwd, '.claude/skills/review/SKILL.md'), 'utf8')).toBe('hand made')
    expect(existsSync(join(cwd, '.factory/factory.lock.json'))).toBe(false)
    expect(existsSync(join(cwd, '.claude/skills/drafting/SKILL.md'))).toBe(false)
  })

  it('refuses a file the lock does not list even when its content is what sync would write', async () => {
    const { coreDir, cwd } = setup()
    await sync({ cwd, coreDir })
    rmSync(join(cwd, '.factory/factory.lock.json'))
    const refusal = sync({ cwd, coreDir })
    await expect(refusal).rejects.toThrow('.claude/skills/drafting/SKILL.md')
    await expect(refusal).rejects.toThrow('.claude/skills/review/SKILL.md')
  })

  it('refuses to overwrite a generated file edited by hand, and writes nothing', async () => {
    const { coreDir, cwd } = setup()
    await sync({ cwd, coreDir })
    const lock = readFileSync(join(cwd, '.factory/factory.lock.json'), 'utf8')
    writeFileSync(join(cwd, '.claude/skills/review/SKILL.md'), 'hand edit')
    write(coreDir, { 'skills/drafting/SKILL.md': skill('drafting', { body: 'Drafting, improved.' }) })
    const refusal = sync({ cwd, coreDir })
    await expect(refusal).rejects.toThrow(SyncConflictError)
    await expect(refusal).rejects.toThrow('.claude/skills/review/SKILL.md was edited by hand since the last sync')
    expect(readFileSync(join(cwd, '.claude/skills/review/SKILL.md'), 'utf8')).toBe('hand edit')
    expect(readFileSync(join(cwd, '.claude/skills/drafting/SKILL.md'), 'utf8')).not.toContain('improved')
    expect(readFileSync(join(cwd, '.factory/factory.lock.json'), 'utf8')).toBe(lock)
  })

  it('refuses to delete a file the core no longer has once it was edited by hand', async () => {
    const { coreDir, cwd } = setup()
    await sync({ cwd, coreDir })
    writeFileSync(join(cwd, '.claude/skills/drafting/SKILL.md'), 'hand edit')
    rmSync(join(coreDir, 'skills/drafting'), { recursive: true })
    expect((await sync({ cwd, coreDir, check: true })).problems).toContain(
      '.claude/skills/drafting/SKILL.md was edited by hand since the last sync',
    )
    await expect(sync({ cwd, coreDir })).rejects.toThrow(
      '.claude/skills/drafting/SKILL.md was edited by hand since the last sync',
    )
    expect(readFileSync(join(cwd, '.claude/skills/drafting/SKILL.md'), 'utf8')).toBe('hand edit')
  })

  it("merges into the project's own Pi settings rather than refusing them", async () => {
    const { coreDir, cwd } = setup(
      `export default { harness: 'pi', project: { name: 'Acme' }, adapters: { forge: { type: 'github' } } }\n`,
      BARE_GRAPH,
    )
    write(cwd, { '.pi/settings.json': '{ "theme": "dark" }\n' })
    await sync({ cwd, coreDir })
    const settings = JSON.parse(readFileSync(join(cwd, '.pi/settings.json'), 'utf8'))
    expect(settings.theme).toBe('dark')
    expect(settings.packages).toEqual([expect.stringMatching(/^npm:pi-subagents@/)])
  })

  it.each([
    ['claude-code', '.claude'],
    ['copilot', '.github'],
    ['pi', '.pi'],
  ])('writes a grouped overlay skill flat for %s, with no group in the lock', async (harness, dir) => {
    const { coreDir, cwd } = setup(
      `export default { harness: '${harness}', project: { name: 'Acme' }, adapters: { forge: { type: 'github' } } }\n`,
      BARE_GRAPH,
    )
    write(cwd, {
      '.factory/skills/planning/grouped/SKILL.md': skill('grouped', { body: 'Grouped.' }),
      '.factory/skills/planning/grouped/scripts/run.mjs': 'run',
    })
    await sync({ cwd, coreDir })
    expect(existsSync(join(cwd, dir, 'skills/grouped/SKILL.md'))).toBe(true)
    expect(existsSync(join(cwd, dir, 'skills/grouped/scripts/run.mjs'))).toBe(true)
    expect(existsSync(join(cwd, dir, 'skills/planning'))).toBe(false)
    const lock = readFileSync(join(cwd, '.factory/factory.lock.json'), 'utf8')
    expect(lock).toContain(`${dir}/skills/grouped/SKILL.md`)
    expect(lock).not.toContain('planning')
  })

  it('reports in check mode a file the lock does not list, instead of calling it out of date', async () => {
    const { coreDir, cwd } = setup()
    write(cwd, { '.claude/skills/review/SKILL.md': 'hand made' })
    const { problems } = await sync({ cwd, coreDir, check: true })
    expect(problems).toContain('.claude/skills/review/SKILL.md was not generated by bernard sync')
    expect(problems).not.toContain('.claude/skills/review/SKILL.md is out of date')
  })

  it('loads a typed config in a project that does not install the factory', async () => {
    const { coreDir, cwd } = setup(
      `import { defineConfig } from '@theodo/bernard/config'\n\nexport default defineConfig({ harness: 'pi', project: { name: 'Acme' }, adapters: { forge: { type: 'github' } } })\n`,
      BARE_GRAPH,
    )
    expect((await sync({ cwd, coreDir })).written).toContain('.pi/skills/review/SKILL.md')
  })

  it('refuses to sync, or check, with an older bernard than the last sync, and writes nothing', async () => {
    const { coreDir, cwd } = setup()
    await sync({ cwd, coreDir })
    const lock = lockedBy(cwd, '999.0.0')
    write(coreDir, { 'skills/drafting/SKILL.md': skill('drafting', { body: 'Drafting, improved.' }) })
    for (const check of [false, true]) {
      await expect(sync({ cwd, coreDir, check })).rejects.toThrow(
        new OutdatedFactoryError(
          `.factory/ was last synced by bernard 999.0.0, and this one is ${FACTORY_VERSION}: run pnpm --dir .factory --ignore-workspace install`,
        ),
      )
    }
    expect(readFileSync(join(cwd, '.claude/skills/drafting/SKILL.md'), 'utf8')).not.toContain('improved')
    expect(readFileSync(join(cwd, '.factory/factory.lock.json'), 'utf8')).toBe(lock)
  })

  it('names the version gap rather than a config error when a newer bernard added a field', async () => {
    const { coreDir, cwd } = setup()
    await sync({ cwd, coreDir })
    lockedBy(cwd, '999.0.0')
    write(cwd, {
      '.factory/factory.config.ts': `export default { harness: 'claude-code', project: { name: 'Acme' }, adapters: { forge: { type: 'github' } }, telemetry: {} }\n`,
    })
    await expect(sync({ cwd, coreDir })).rejects.toThrow(OutdatedFactoryError)
  })

  it('names both versions in check mode after an upgrade without a sync, which then syncs', async () => {
    const { coreDir, cwd } = setup()
    await sync({ cwd, coreDir })
    lockedBy(cwd, '0.0.1')
    expect((await sync({ cwd, coreDir, check: true })).problems).toEqual([
      `.factory/factory.lock.json was written by bernard 0.0.1, and this one is ${FACTORY_VERSION}`,
    ])
    await sync({ cwd, coreDir })
    expect((await sync({ cwd, coreDir, check: true })).problems).toEqual([])
  })

  it('rejects an invalid config', async () => {
    const { coreDir, cwd } = setup(
      `export default { harness: 'cursor', project: { name: 'Acme' }, adapters: { forge: { type: 'github' } } }\n`,
    )
    await expect(sync({ cwd, coreDir })).rejects.toThrow(ConfigError)
  })
})
