import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it } from 'vitest'
import { ConfigError } from '#cli/config.ts'
import { FACTORY_VERSION } from '#cli/package.ts'
import { syncLockPath } from './lock.ts'
import { OutdatedFactoryError, pendingUpgrade, SyncConflictError, sync } from './sync.ts'

function write(root: string, files: Record<string, string>) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
  }
}

const REVIEWER = `defineAgent({ name: 'review-tests', description: 'Reviews.', model: 'deep', prompt: 'Review.' })`

const skillsOf = ({ drafting = 'Drafting.', reviewers = '' } = {}) =>
  `{ review: { description: 'Reviews the change.', prompt: definePrompt(z.strictObject({}), (_params, { project }) => \`Review \${project.name}.\`)(), disableModelInvocation: true${reviewers && `, subagents: [${reviewers}]`} }${drafting && `, drafting: { description: 'Drafts.', prompt: '${drafting}' }`} }`

const config = ({ harness = 'claude-code', skills = skillsOf() } = {}) =>
  `import { defineAgent, definePrompt, z } from '@theodo/bernard/config'\nexport default { harness: '${harness}', project: { name: 'Acme' }, adapters: { forge: { type: 'github' } }, skills: ${skills} }\n`

const pipelinesOf = (pipelines: string, fields = '') =>
  `import { z } from '@theodo/bernard/config'\nexport default { pipelines: ${pipelines}${fields && `, ${fields}`} }\n`

const graphOf = (review: string, fields = '') =>
  pipelinesOf(
    `{ main: { delivery: { graphs: { ticket: { start: 'review', steps: { review: ${review}, report: { prompt: 'Report.', onPass: 'DONE' } } } } } } }`,
    fields,
  )

const HANDOFF = `handoffs: { verdict: { verdict: z.enum(['approved', 'changes']) } }`

const GRAPH = graphOf(`{ prompt: 'Review.', onPass: 'report', handoff: 'verdict' }`, HANDOFF)

const BARE_GRAPH = graphOf(`{ prompt: 'Review.', onPass: 'report' }`)

function setup(text = config(), pipelines = GRAPH) {
  const cwd = tempFolder('factory-project-')
  write(cwd, { '.factory/factory.config.ts': text, '.factory/pipelines.ts': pipelines })
  return { cwd }
}

// Warning: a copy of the project under another path, since a config already loaded stays in the module cache.
function reconfigured(cwd: string, skills: string): string {
  const copy = tempFolder('factory-project-')
  cpSync(cwd, copy, { recursive: true })
  write(copy, { '.factory/factory.config.ts': config({ skills }) })
  return copy
}

/** Rewrites the project's lock as if that version of bernard had written it, and returns the lock. */
function lockedBy(cwd: string, version: string): string {
  const path = join(cwd, '.factory/factory.lock.json')
  const lock = `${JSON.stringify({ ...JSON.parse(readFileSync(path, 'utf8')), factoryVersion: version }, null, 2)}\n`
  writeFileSync(path, lock)
  return lock
}

async function syncedProject() {
  const { cwd } = setup()
  await sync({ cwd })
  return cwd
}

describe('sync', () => {
  it('writes the harness files and a lock, after which check finds nothing to do', async () => {
    const { cwd } = setup()
    const report = await sync({ cwd })
    expect(report.written).toEqual([
      '.claude/skills/review/SKILL.md',
      '.claude/skills/drafting/SKILL.md',
      '.claude/hooks/sync-factory.sh',
      '.claude/settings.json',
      '.factory/README.md',
    ])
    const review = readFileSync(join(cwd, '.claude/skills/review/SKILL.md'), 'utf8')
    expect(review).toContain('Review Acme.')
    expect(review).toContain('disable-model-invocation: true')
    expect(JSON.parse(readFileSync(join(cwd, '.factory/factory.lock.json'), 'utf8')).harness).toBe('claude-code')
    expect((await sync({ cwd, check: true })).problems).toEqual([])
  })

  it('never loads the local config, and writes the same files and lock with one', async () => {
    const { cwd } = setup(config({ skills: skillsOf({ reviewers: REVIEWER }) }))
    await sync({ cwd })
    const agent = readFileSync(join(cwd, '.claude/agents/review-tests.md'), 'utf8')
    const lock = readFileSync(join(cwd, '.factory/factory.lock.json'), 'utf8')
    write(cwd, { '.factory/factory.local.ts': `throw new Error('the local config was loaded')\n` })

    expect((await sync({ cwd, check: true })).problems).toEqual([])
    await sync({ cwd })

    expect(agent).toContain('model: opus')
    expect(readFileSync(join(cwd, '.claude/agents/review-tests.md'), 'utf8')).toBe(agent)
    expect(readFileSync(join(cwd, '.factory/factory.lock.json'), 'utf8')).toBe(lock)
  })

  it('writes again only the files that changed', async () => {
    const cwd = await syncedProject()
    const review = join(cwd, '.claude/skills/review/SKILL.md')
    const drafting = join(cwd, '.claude/skills/drafting/SKILL.md')
    utimesSync(review, 1, 1)
    rmSync(drafting)
    expect((await sync({ cwd, check: true })).problems).toEqual(['.claude/skills/drafting/SKILL.md is missing'])

    await sync({ cwd })

    expect(statSync(review).mtimeMs).toBe(1000)
    expect(existsSync(drafting)).toBe(true)
  })

  it('holds its lock while it loads the config, and a check does not', async () => {
    const probing = () => {
      const { cwd } = setup()
      write(cwd, {
        '.factory/factory.config.ts': `import { existsSync } from 'node:fs'\nexport default { harness: 'claude-code', project: { name: 'Acme' }, adapters: { forge: { type: 'github' } }, skills: { [existsSync('${syncLockPath(cwd)}') ? 'locked' : 'free']: { description: 'Reviews.', prompt: 'Review.' } } }\n`,
      })
      return cwd
    }

    expect((await sync({ cwd: probing() })).written).toContain('.claude/skills/locked/SKILL.md')
    expect((await sync({ cwd: probing(), check: true })).problems).toContain('.claude/skills/free/SKILL.md is missing')
  })

  it('reports a generated file edited by hand', async () => {
    const cwd = await syncedProject()
    writeFileSync(join(cwd, '.claude/skills/review/SKILL.md'), 'hand edit')
    expect((await sync({ cwd, check: true })).problems).toEqual([
      '.claude/skills/review/SKILL.md was edited by hand since the last sync',
    ])
  })

  it('reports a skill whose prompt changed since the last sync as out of date', async () => {
    const synced = await syncedProject()
    const cwd = reconfigured(synced, skillsOf({ drafting: 'Drafting, improved.' }))
    expect((await sync({ cwd, check: true })).problems).toEqual([
      '.claude/skills/drafting/SKILL.md is out of date',
      '.factory/factory.lock.json is out of date',
    ])
    await sync({ cwd })
    expect(readFileSync(join(cwd, '.claude/skills/drafting/SKILL.md'), 'utf8')).toContain('Drafting, improved.')
  })

  it('removes the files of a skill the config no longer declares', async () => {
    const synced = await syncedProject()
    const cwd = reconfigured(synced, skillsOf({ drafting: '' }))
    expect((await sync({ cwd, check: true })).problems).toContain(
      '.claude/skills/drafting/SKILL.md is no longer generated',
    )
    const lock = readFileSync(join(cwd, '.factory/factory.lock.json'), 'utf8')
    expect((await sync({ cwd })).deleted).toEqual(['.claude/skills/drafting/SKILL.md'])
    expect(existsSync(join(cwd, '.claude/skills/drafting'))).toBe(false)

    writeFileSync(join(cwd, '.factory/factory.lock.json'), lock)
    expect((await sync({ cwd, check: true })).problems).toEqual(['.factory/factory.lock.json is out of date'])
  })

  describe('a switch of harness', () => {
    const settingsOf = (cwd: string, folder: string) =>
      JSON.parse(readFileSync(join(cwd, folder, 'settings.json'), 'utf8'))

    function switched(cwd: string, harness: string): string {
      const copy = tempFolder('factory-project-')
      cpSync(cwd, copy, { recursive: true })
      write(copy, { '.factory/factory.config.ts': config({ harness }) })
      return copy
    }

    async function syncedWith(harness: string, settings: object) {
      const { cwd } = setup(config({ harness }))
      const folder = harness === 'pi' ? '.pi' : '.claude'
      write(cwd, { [`${folder}/settings.json`]: JSON.stringify(settings) })
      await sync({ cwd })
      return cwd
    }

    it('takes its own hook out of the Claude Code settings, and keeps the keys of the project', async () => {
      const mine = { matcher: 'Bash', hooks: [{ type: 'command', command: 'mine' }] }
      const settings = { model: 'opus', hooks: { PostToolUse: [mine] } }
      const cwd = switched(await syncedWith('claude-code', settings), 'copilot')

      expect((await sync({ cwd, check: true })).problems).toContain('.claude/settings.json is no longer generated')
      const report = await sync({ cwd })

      expect(settingsOf(cwd, '.claude')).toEqual(settings)
      expect(report.deleted).not.toContain('.claude/settings.json')
      expect((await sync({ cwd, check: true })).problems).toEqual([])
    })

    it('takes its own package out of the Pi settings, even once the project edited them', async () => {
      const cwd = switched(await syncedWith('pi', { packages: ['npm:mine'] }), 'claude-code')
      write(cwd, { '.pi/settings.json': JSON.stringify({ ...settingsOf(cwd, '.pi'), theme: 'dark' }) })

      await sync({ cwd })

      expect(settingsOf(cwd, '.pi')).toEqual({ packages: ['npm:mine'], theme: 'dark' })
    })

    it('writes nothing when it cannot read the settings it leaves', async () => {
      const cwd = switched(await syncedWith('claude-code', {}), 'copilot')
      write(cwd, { '.claude/settings.json': JSON.stringify({ hooks: [] }) })

      await expect(sync({ cwd })).rejects.toThrow('.claude/settings.json')

      expect(existsSync(join(cwd, '.github'))).toBe(false)
    })

    it('deletes a settings file that held nothing but its own entries', async () => {
      const cwd = switched(await syncedWith('claude-code', {}), 'copilot')

      expect((await sync({ cwd })).deleted).toContain('.claude/settings.json')
      expect(existsSync(join(cwd, '.claude'))).toBe(false)
    })
  })

  it('refuses a lock entry that points outside the project, and leaves that file alone', async () => {
    const cwd = await syncedProject()
    const outside = join(dirname(cwd), `${basename(cwd)}-outside.txt`)
    writeFileSync(outside, 'keep me')
    const lockPath = join(cwd, '.factory/factory.lock.json')
    const lock = JSON.parse(readFileSync(lockPath, 'utf8'))
    const hash = createHash('sha256').update('keep me').digest('hex')
    writeFileSync(lockPath, JSON.stringify({ ...lock, files: { ...lock.files, [`../${basename(outside)}`]: hash } }))
    await expect(sync({ cwd })).rejects.toThrow('must be a relative path that stays inside its folder')
    expect(readFileSync(outside, 'utf8')).toBe('keep me')
    rmSync(outside)
  })

  it('refuses to overwrite a file the lock does not list, and writes nothing', async () => {
    const { cwd } = setup()
    write(cwd, { '.claude/skills/review/SKILL.md': 'hand made' })
    const refusal = sync({ cwd })
    await expect(refusal).rejects.toThrow(SyncConflictError)
    await expect(refusal).rejects.toThrow('.claude/skills/review/SKILL.md')
    expect(readFileSync(join(cwd, '.claude/skills/review/SKILL.md'), 'utf8')).toBe('hand made')
    expect(existsSync(join(cwd, '.factory/factory.lock.json'))).toBe(false)
    expect(existsSync(join(cwd, '.claude/skills/drafting/SKILL.md'))).toBe(false)
  })

  it('refuses a file the lock does not list even when its content is what sync would write', async () => {
    const cwd = await syncedProject()
    rmSync(join(cwd, '.factory/factory.lock.json'))
    const refusal = sync({ cwd })
    await expect(refusal).rejects.toThrow('.claude/skills/drafting/SKILL.md')
    await expect(refusal).rejects.toThrow('.claude/skills/review/SKILL.md')
  })

  it('refuses to overwrite a generated file edited by hand, and writes nothing', async () => {
    const synced = await syncedProject()
    const lock = readFileSync(join(synced, '.factory/factory.lock.json'), 'utf8')
    writeFileSync(join(synced, '.claude/skills/review/SKILL.md'), 'hand edit')
    const cwd = reconfigured(synced, skillsOf({ drafting: 'Drafting, improved.' }))
    const refusal = sync({ cwd })
    await expect(refusal).rejects.toThrow(SyncConflictError)
    await expect(refusal).rejects.toThrow('.claude/skills/review/SKILL.md was edited by hand since the last sync')
    expect(readFileSync(join(cwd, '.claude/skills/review/SKILL.md'), 'utf8')).toBe('hand edit')
    expect(readFileSync(join(cwd, '.claude/skills/drafting/SKILL.md'), 'utf8')).not.toContain('improved')
    expect(readFileSync(join(cwd, '.factory/factory.lock.json'), 'utf8')).toBe(lock)
  })

  it('refuses to delete a file of a skill no longer declared once it was edited by hand', async () => {
    const synced = await syncedProject()
    writeFileSync(join(synced, '.claude/skills/drafting/SKILL.md'), 'hand edit')
    const cwd = reconfigured(synced, skillsOf({ drafting: '' }))
    expect((await sync({ cwd, check: true })).problems).toEqual([
      '.claude/skills/drafting/SKILL.md was edited by hand since the last sync',
      '.factory/factory.lock.json is out of date',
    ])
    await expect(sync({ cwd })).rejects.toThrow(
      '.claude/skills/drafting/SKILL.md was edited by hand since the last sync',
    )
    expect(readFileSync(join(cwd, '.claude/skills/drafting/SKILL.md'), 'utf8')).toBe('hand edit')
  })

  it("merges into the project's own Pi settings rather than refusing them", async () => {
    const { cwd } = setup(config({ harness: 'pi' }), BARE_GRAPH)
    write(cwd, { '.pi/settings.json': '{ "theme": "dark" }\n' })
    await sync({ cwd })
    const settings = JSON.parse(readFileSync(join(cwd, '.pi/settings.json'), 'utf8'))
    expect(settings.theme).toBe('dark')
    expect(settings.packages).toEqual([expect.stringMatching(/^npm:pi-subagents@/)])
  })

  it.each([
    ['claude-code', '.claude/skills/review/SKILL.md', '.claude/agents/review-tests.md'],
    ['copilot', '.github/skills/review/SKILL.md', '.github/agents/review-tests.agent.md'],
    ['pi', '.pi/skills/review/SKILL.md', '.pi/agents/review-tests.md'],
  ])('writes a declared skill and the subagent it launches for %s', async (...[harness, skill, agent]) => {
    const models = `models: { copilot: { deep: 'gpt-5' }, pi: { deep: 'sonnet' } }`
    const text = config({ harness, skills: skillsOf({ reviewers: REVIEWER }) }).replace('skills:', `${models}, skills:`)
    const { cwd } = setup(text, BARE_GRAPH)
    const { written } = await sync({ cwd })
    expect(written).toEqual(expect.arrayContaining([skill, agent]))
    expect(readFileSync(join(cwd, agent), 'utf8')).toContain('Review.')
  })

  it('reports in check mode a file the lock does not list, instead of calling it out of date', async () => {
    const { cwd } = setup()
    write(cwd, { '.claude/skills/review/SKILL.md': 'hand made' })
    const { problems } = await sync({ cwd, check: true })
    expect(problems).toContain('.claude/skills/review/SKILL.md was not generated by bernard sync')
    expect(problems).not.toContain('.claude/skills/review/SKILL.md is out of date')
  })

  it('loads a typed config in a project that does not install the factory', async () => {
    const { cwd } = setup(
      `import { defineConfig } from '@theodo/bernard/config'\n\nexport default defineConfig({ harness: 'pi', project: { name: 'Acme' }, adapters: { forge: { type: 'github' } }, skills: { review: { description: 'Reviews.', prompt: 'Review.' } } })\n`,
      BARE_GRAPH,
    )
    expect((await sync({ cwd })).written).toContain('.pi/skills/review/SKILL.md')
  })

  it('refuses to sync, or check, with an older bernard than the last sync, and writes nothing', async () => {
    const synced = await syncedProject()
    const cwd = reconfigured(synced, skillsOf({ drafting: 'Drafting, improved.' }))
    const lock = lockedBy(cwd, '999.0.0')
    for (const check of [false, true]) {
      await expect(sync({ cwd, check })).rejects.toThrow(
        new OutdatedFactoryError(
          `.factory/ was last synced by bernard 999.0.0, and this one is ${FACTORY_VERSION}: run pnpm --dir .factory --ignore-workspace install`,
        ),
      )
    }
    expect(readFileSync(join(cwd, '.claude/skills/drafting/SKILL.md'), 'utf8')).not.toContain('improved')
    expect(readFileSync(join(cwd, '.factory/factory.lock.json'), 'utf8')).toBe(lock)
  })

  it('names the version gap rather than a config error when a newer bernard added a field', async () => {
    const cwd = await syncedProject()
    lockedBy(cwd, '999.0.0')
    write(cwd, {
      '.factory/factory.config.ts': `export default { harness: 'claude-code', project: { name: 'Acme' }, adapters: { forge: { type: 'github' } }, telemetry: {} }\n`,
    })
    await expect(sync({ cwd })).rejects.toThrow(OutdatedFactoryError)
  })

  it('names both versions in check mode after an upgrade without a sync, which then syncs', async () => {
    const cwd = await syncedProject()
    lockedBy(cwd, '0.0.1')
    expect((await sync({ cwd, check: true })).problems).toEqual([
      `.factory/factory.lock.json was written by bernard 0.0.1, and this one is ${FACTORY_VERSION}`,
    ])
    await sync({ cwd })
    expect((await sync({ cwd, check: true })).problems).toEqual([])
  })

  it.each([
    ['0.0.1', `bernard 0.0.1 → ${FACTORY_VERSION}: read what changed after 0.0.1 in`],
    [FACTORY_VERSION, undefined],
  ])(
    'points a project last synced by %s to the changelog only after an upgrade, until it syncs',
    async (version, notice) => {
      const cwd = await syncedProject()
      lockedBy(cwd, version)
      const expected = notice === undefined ? undefined : expect.stringContaining(notice)
      expect((await sync({ cwd, check: true })).upgrade).toEqual(expected)
      expect(pendingUpgrade(cwd)).toEqual(expected)
      expect((await sync({ cwd })).upgrade).toEqual(expected)
      expect((await sync({ cwd })).upgrade).toBeUndefined()
    },
  )

  it.each(['claude-code', 'copilot', 'pi'])(
    'links the guides and the changelog at its version on %s',
    async (harness) => {
      const { cwd } = setup(config({ harness }), BARE_GRAPH)
      await sync({ cwd })
      const readme = readFileSync(join(cwd, '.factory/README.md'), 'utf8')
      const guides = `https://github.com/theodo-group/bernard/blob/v${FACTORY_VERSION}`
      expect(readme).toContain(`](${guides}/docs/getting-started.md)`)
      expect(readme).toContain(`](${guides}/CHANGELOG.md)`)
    },
  )

  it("refuses to overwrite the project's own .factory/README.md", async () => {
    const { cwd } = setup()
    write(cwd, { '.factory/README.md': 'our notes' })
    await expect(sync({ cwd })).rejects.toThrow('.factory/README.md was not generated by bernard sync')
    expect(readFileSync(join(cwd, '.factory/README.md'), 'utf8')).toBe('our notes')
  })

  it('rejects an invalid config', async () => {
    const { cwd } = setup(config({ harness: 'cursor' }))
    await expect(sync({ cwd })).rejects.toThrow(ConfigError)
  })
})
