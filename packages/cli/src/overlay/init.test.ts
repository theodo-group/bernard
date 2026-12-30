import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ciFix } from '@bernard/contracts/core/prompts/ci-fix'
import type { Prompt } from '@bernard/contracts/prompt/prompt'
import { tempFolder } from '@bernard/testing/temp-folder'
import { beforeAll, describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { ConfigError, loadConfig } from '#cli/config.ts'
import { sync } from '#cli/sync/sync.ts'
import { type InitReport, init } from './init.ts'
import { promptContext } from './prompts.ts'

const project = () => tempFolder('factory-init-')

const PINNED = '{ "devDependencies": { "@theodo/bernard": "file:./theodo-bernard.tgz" } }\n'

/** The factory installed in `.factory/`, as a project pins it (IDR packaging-and-process). */
function install(cwd: string): string {
  mkdirSync(join(cwd, '.factory/node_modules'), { recursive: true })
  writeFileSync(join(cwd, '.factory/package.json'), PINNED)
  return cwd
}

describe('init', () => {
  it.each([
    { harness: 'claude-code', forge: 'github', nativeDir: '.claude' },
    { harness: 'pi', forge: 'gitlab', nativeDir: '.pi' },
    { harness: 'copilot', forge: 'azure-devops', nativeDir: '.github' },
  ] as const)(
    'starts an overlay that syncs green on $harness with $forge, whose core prompts drive the forge with bernard',
    async ({ harness, forge, nativeDir }) => {
      const cwd = project()
      await init({ cwd, harness, forge, name: 'Acme' })
      const config = await loadConfig(join(cwd, '.factory'))
      expect(config).toMatchObject({ harness, project: { name: 'Acme' }, adapters: { forge: { type: forge } } })
      expect(existsSync(join(cwd, '.factory/factory.lock.json'))).toBe(false)
      const fix: Prompt = ciFix()
      const prompt = fix.text(promptContext(config))
      expect(prompt).toContain("bernard merge --failed-log '<link>'")
      expect(prompt).not.toMatch(/`(gh|glab|az) /)

      const report = await sync({ cwd })
      expect(report.written.length).toBeGreaterThan(0)
      expect(report.written.every((file) => file.startsWith(`${nativeDir}/`) || file === '.factory/README.md')).toBe(
        true,
      )
      expect((await sync({ cwd, check: true })).problems).toEqual([])
    },
  )

  it("writes the starter's pipelines beside its config, which holds none, in an ES module", async () => {
    const cwd = project()
    await init({ cwd, harness: 'claude-code', forge: 'github', name: 'Acme' })
    expect(readFileSync(join(cwd, '.factory/pipelines.ts'), 'utf8')).toContain('export default definePipelines(')
    expect(readFileSync(join(cwd, '.factory/factory.config.ts'), 'utf8')).not.toContain('pipelines')
    expect(readFileSync(join(cwd, '.factory/package.json'), 'utf8')).toBe('{\n  "type": "module"\n}\n')
    expect(readdirSync(join(cwd, '.factory')).toSorted()).toEqual([
      'factory.config.ts',
      'package.json',
      'pipelines.ts',
      'prompts',
      'skills.ts',
      'slots.ts',
    ])
    expect((await loadConfig(join(cwd, '.factory'))).pipelines.default?.upstream).toMatchObject({
      start: 'plan',
      steps: {
        plan: {
          interactive: true,
          description: 'Plan a feature with the developer, in its `plan.md`.',
          onPass: 'tickets',
        },
        tickets: { onPass: 'DELIVER' },
      },
    })
  })

  describe('the maintenance workflow', () => {
    const workflow = (cwd: string) => join(cwd, '.github/workflows/maintenance.yml')

    describe.each([
      {
        harness: 'claude-code',
        npmPackage: '@anthropic-ai/claude-code',
        secrets: ['BERNARD_GH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN or ANTHROPIC_API_KEY'],
        credentials: ['GH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY'],
      },
      {
        harness: 'copilot',
        npmPackage: '@github/copilot',
        secrets: ['BERNARD_GH_TOKEN', 'COPILOT_GITHUB_TOKEN'],
        credentials: ['GH_TOKEN', 'COPILOT_GITHUB_TOKEN'],
      },
    ] as const)('on $harness', ({ harness, npmPackage, secrets, credentials }) => {
      let maintenance: InitReport['maintenance']
      let on: Record<string, unknown>
      let steps: { uses?: string; run?: string; with?: object; env?: Record<string, string> }[]

      beforeAll(async () => {
        const cwd = project()
        ;({ maintenance } = await init({ cwd, harness, forge: 'github', name: 'Acme' }))
        const parsed = parse(readFileSync(workflow(cwd), 'utf8'))
        on = parsed.on
        steps = parsed.jobs.maintenance.steps
      })

      it('is written for GitHub, with the secrets it needs reported', () => {
        expect(maintenance).toEqual({ state: 'written', path: '.github/workflows/maintenance.yml', secrets })
      })

      it('runs every day, and by hand', () => {
        expect(on.schedule).toEqual([{ cron: expect.stringMatching(/^\d+ \d+ \* \* \*$/) }])
        expect(on).toHaveProperty('workflow_dispatch')
      })

      it('checks out the whole history, which the scan compares, with the token that starts the checks', () => {
        expect(steps[0]).toMatchObject({
          uses: expect.stringContaining('actions/checkout'),
          with: { 'fetch-depth': 0, token: expect.stringContaining('secrets.BERNARD_GH_TOKEN') },
        })
      })

      it('installs the harness, and gives the run its credentials and those of the forge', () => {
        expect(steps.flatMap(({ run }) => run?.match(/npm install --global pnpm (\S+)/)?.[1] ?? [])).toEqual([
          npmPackage,
        ])
        expect(steps.at(-1)?.env).toEqual(
          Object.fromEntries(
            credentials.map((name) => [name, `\${{ secrets.${name === 'GH_TOKEN' ? 'BERNARD_GH_TOKEN' : name} }}`]),
          ),
        )
      })

      it('runs the pipeline in the job, then deletes the branch of the feature', () => {
        const [name, run, cleanUp] = steps.at(-1)?.run?.trim().split('\n') ?? []
        expect(name).toBe('feature="maintenance-$(date -u +%F)"')
        expect(run).toContain('bernard run "$feature" --pipeline maintenance --foreground --yes')
        expect(cleanUp).toBe('git push origin --delete "feat/$feature"')
      })
    })

    it.each([
      { harness: 'claude-code', forge: 'gitlab', why: 'which it does not run on' },
      { harness: 'pi', forge: 'github', why: 'which bernard run cannot drive' },
    ] as const)('is not written on $harness with $forge, $why', async ({ harness, forge }) => {
      const cwd = project()
      const { maintenance } = await init({ cwd, harness, forge, name: 'Acme' })
      expect(maintenance).toEqual({ state: 'none' })
      expect(existsSync(join(cwd, '.github'))).toBe(false)
    })

    it('leaves a workflow of that name as it is', async () => {
      const cwd = project()
      mkdirSync(join(cwd, '.github/workflows'), { recursive: true })
      writeFileSync(workflow(cwd), 'mine')
      const { maintenance } = await init({ cwd, harness: 'claude-code', forge: 'github', name: 'Acme' })
      expect(maintenance).toEqual({ state: 'kept', path: '.github/workflows/maintenance.yml' })
      expect(readFileSync(workflow(cwd), 'utf8')).toBe('mine')
    })
  })

  it('refuses a project that has an overlay, and leaves it untouched', async () => {
    const cwd = project()
    mkdirSync(join(cwd, '.factory'))
    writeFileSync(join(cwd, '.factory/factory.config.ts'), 'mine')
    await expect(init({ cwd, harness: 'pi', forge: 'github', name: 'Acme' })).rejects.toThrow(ConfigError)
    expect(readdirSync(join(cwd, '.factory'))).toEqual(['factory.config.ts'])
    expect(readFileSync(join(cwd, '.factory/factory.config.ts'), 'utf8')).toBe('mine')
  })

  it("starts an overlay next to the factory's install, and makes it an ES module that keeps its pin", async () => {
    const cwd = install(project())
    await init({ cwd, harness: 'claude-code', forge: 'github', name: 'Acme' })
    expect((await loadConfig(join(cwd, '.factory'))).project.name).toBe('Acme')
    expect(JSON.parse(readFileSync(join(cwd, '.factory/package.json'), 'utf8'))).toEqual({
      ...JSON.parse(PINNED),
      type: 'module',
    })
  })

  it("adds the scratch folder and the factory's install to the .gitignore, once", async () => {
    const cwd = project()
    writeFileSync(join(cwd, '.gitignore'), 'node_modules')
    expect(await init({ cwd, harness: 'claude-code', forge: 'github', name: 'Acme' })).toMatchObject({
      ignored: ['/tmp/factory/', '/.factory/node_modules/'],
    })
    expect(readFileSync(join(cwd, '.gitignore'), 'utf8')).toBe('node_modules\n/tmp/factory/\n/.factory/node_modules/\n')

    const ignored = project()
    writeFileSync(join(ignored, '.gitignore'), 'tmp/factory/\n.factory/node_modules\n')
    expect(await init({ cwd: ignored, harness: 'claude-code', forge: 'github', name: 'Acme' })).toMatchObject({
      ignored: [],
    })
    expect(readFileSync(join(ignored, '.gitignore'), 'utf8')).toBe('tmp/factory/\n.factory/node_modules\n')
  })

  it('writes any project name as it is', async () => {
    const cwd = project()
    const name = "L'Atelier \\ du\r\ncode"
    await init({ cwd, harness: 'claude-code', forge: 'github', name })
    expect((await loadConfig(join(cwd, '.factory'))).project.name).toBe(name)
  })

  it('leaves no overlay behind when its config does not load', async () => {
    const cwd = project()
    await expect(init({ cwd, harness: 'claude-code', forge: 'github', name: '' })).rejects.toThrow()
    expect(existsSync(join(cwd, '.factory'))).toBe(false)
  })

  it("leaves only the factory's install behind, untouched, when its config does not load", async () => {
    const cwd = install(project())
    await expect(init({ cwd, harness: 'claude-code', forge: 'github', name: '' })).rejects.toThrow()
    expect(readdirSync(join(cwd, '.factory')).sort()).toEqual(['node_modules', 'package.json'])
    expect(readFileSync(join(cwd, '.factory/package.json'), 'utf8')).toBe(PINNED)
  })
})
