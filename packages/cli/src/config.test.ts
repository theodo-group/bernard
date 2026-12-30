import { chmodSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isPrompt } from '@bernard/contracts/prompt/prompt'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it } from 'vitest'
import { ConfigError, loadConfig } from './config.ts'

const TEAM = `export default {
  harness: 'claude-code',
  project: { name: 'App' },
  models: { claudeCode: { fast: 'haiku' }, pi: { fast: 'team-fast', deep: 'team-deep' } },
  adapters: {
    forge: { type: 'github' },
    runner: { type: 'coder', template: 'app', repo: 'git@example.com:app.git' },
  },
}
`

/** A `.factory/` holding the team config, and the local config and the pipelines when given. */
function factory({
  team = TEAM,
  local,
  pipelines,
}: {
  team?: string
  local?: string
  pipelines?: string
} = {}): string {
  const dir = join(tempFolder('bernard-config-'), '.factory')
  mkdirSync(dir)
  writeFileSync(join(dir, 'factory.config.ts'), team)
  if (local !== undefined) {
    writeFileSync(join(dir, 'factory.local.ts'), local)
  }
  if (pipelines !== undefined) {
    writeFileSync(join(dir, 'pipelines.ts'), pipelines)
  }
  return dir
}

describe('loadConfig with a local config', () => {
  it('resolves the team config as it is when there is no local file', async () => {
    const config = await loadConfig(factory())
    expect(config.harness).toBe('claude-code')
    expect(config.adapters.runner).toEqual({
      type: 'coder',
      template: 'app',
      repo: 'git@example.com:app.git',
      local: false,
      supervisor: 'none',
      maxWorkspaces: 6,
    })
  })

  it('resolves the same models and harness with a local runner as without a local file', async () => {
    const local = `import { defineLocalConfig } from '@theodo/bernard/config'
export default defineLocalConfig({ adapters: { runner: { type: 'coder', local: true } } })`
    const withLocal = await loadConfig(factory({ local }))
    const without = await loadConfig(factory())
    expect(withLocal.models).toEqual(without.models)
    expect(withLocal.harness).toBe(without.harness)
  })

  it('replaces the team runner with a local one of another type', async () => {
    const local = `export default { adapters: { runner: { type: 'local', worktree: { copy: ['.env'] } } } }`
    const config = await loadConfig(factory({ local }))
    expect(config.adapters.runner).toEqual({
      type: 'local',
      worktree: { copy: ['.env'] },
      supervisor: 'none',
      maxWorkspaces: 6,
    })
  })

  it('merges a local runner of the same type key by key', async () => {
    const local = `export default { adapters: { runner: { type: 'coder', local: true } } }`
    const config = await loadConfig(factory({ local }))
    expect(config.adapters.runner).toEqual({
      type: 'coder',
      template: 'app',
      repo: 'git@example.com:app.git',
      local: true,
      supervisor: 'none',
      maxWorkspaces: 6,
    })
  })

  it("overrides the team's workspace limit with the local one", async () => {
    const local = `export default { adapters: { runner: { type: 'coder', maxWorkspaces: 3 } } }`
    const team = TEAM.replace("repo: 'git@example.com:app.git'", "repo: 'git@example.com:app.git', maxWorkspaces: 5")
    const config = await loadConfig(factory({ local, team }))
    expect(config.adapters.runner?.maxWorkspaces).toBe(3)
  })

  it("replaces the team's worktree.copy list whole with the local one", async () => {
    const team = `export default {
  harness: 'claude-code',
  project: { name: 'App' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local', worktree: { copy: ['.env.team', '.npmrc'] } } },
}`
    const local = `export default { adapters: { runner: { type: 'local', worktree: { copy: ['.env'] } } } }`
    const config = await loadConfig(factory({ local, team }))
    expect(config.adapters.runner).toMatchObject({ worktree: { copy: ['.env'] } })
  })

  it("keeps the team's value for every key the local file sets to undefined", async () => {
    const local = `export default { adapters: undefined }`
    const config = await loadConfig(factory({ local }))
    expect(config.adapters.runner).toMatchObject({ type: 'coder', template: 'app' })
  })

  it('keeps the team runner when the local one is undefined', async () => {
    const local = `export default { adapters: { runner: undefined } }`
    const config = await loadConfig(factory({ local }))
    expect(config.adapters.runner).toMatchObject({ type: 'coder', template: 'app' })
  })

  it('runs on a local copilot over a team on claude-code, whose harness it keeps', async () => {
    const config = await loadConfig(factory({ local: `export default { harness: 'copilot' }` }))
    expect(config.harness).toBe('copilot')
    expect(config.teamHarness).toBe('claude-code')
  })

  it("takes a local harness that is the team's", async () => {
    const config = await loadConfig(factory({ local: `export default { harness: 'claude-code' }` }))
    expect(config.harness).toBe('claude-code')
  })

  it.each([
    { team: 'claude-code', local: 'pi', allowed: 'claude-code, copilot' },
    { team: 'claude-code', local: 'cursor', allowed: 'claude-code, copilot' },
    { team: 'copilot', local: 'claude-code', allowed: 'copilot' },
    { team: 'pi', local: 'copilot', allowed: 'pi' },
  ])("refuses a local $local, which does not read a team's $team files", async ({ team, local, allowed }) => {
    const dir = factory({
      team: TEAM.replace("harness: 'claude-code'", `harness: '${team}'`),
      local: `export default { harness: '${local}' }`,
    })
    const error = await loadConfig(dir).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ConfigError)
    expect(error).toHaveProperty(
      'message',
      `${join(dir, 'factory.local.ts')}: the harness "${local}" does not read the files rendered for the team's "${team}" (allowed: ${allowed})`,
    )
  })

  it('reports a wrong team harness that a local one would hide, under the team file', async () => {
    const team = TEAM.replace("harness: 'claude-code'", "harness: 'claude'")
    const dir = factory({ team, local: `export default { harness: 'copilot' }` })
    await expect(loadConfig(dir)).rejects.toThrow(/factory\.config\.ts: invalid config[\s\S]*harness/)
  })

  it("merges the local models over the team's, tier by tier", async () => {
    const local = `export default { models: { pi: { fast: 'mine' }, copilot: { deep: 'gpt-deep' } } }`
    const config = await loadConfig(factory({ local }))
    expect(config.models).toEqual({
      claudeCode: { fast: 'haiku' },
      pi: { fast: 'mine', deep: 'team-deep' },
      copilot: { deep: 'gpt-deep' },
    })
  })

  describe('whose harness is a local copilot', () => {
    const tiered = `export default { pipelines: { main: { delivery: { graphs: { ticket: { start: 'report', steps: { report: { prompt: 'Report.', model: 'deep', effort: 'high', onPass: 'DONE' } } } } } } } }`
    const team = TEAM.replace("fast: 'haiku'", "effort: { deep: 'high' }")

    it('refuses a step whose tier has no Copilot model', async () => {
      const dir = factory({ team, pipelines: tiered, local: `export default { harness: 'copilot' }` })
      await expect(loadConfig(dir)).rejects.toThrow('"deep" has no model in models.copilot')
    })

    it("takes the tier's model from the local models, and keeps the team's effort valid", async () => {
      const local = `export default { harness: 'copilot', models: { copilot: { deep: 'gpt-deep' } } }`
      const config = await loadConfig(factory({ team, pipelines: tiered, local }))
      expect(config.models).toMatchObject({ claudeCode: { effort: { deep: 'high' } }, copilot: { deep: 'gpt-deep' } })
    })

    it("lets the optimise pipeline write the folders of the team's harness", async () => {
      const config = await loadConfig(factory({ local: `export default { harness: 'copilot' }` }))
      expect(config.pipelines.optimise?.scopes['optimise--optimise']?.write).toEqual([
        '.factory/**',
        '.claude/**',
        'docs/features/*/optimise.json',
      ])
    })
  })

  it('refuses a local file that does not export an object, naming the file', async () => {
    const error = await loadConfig(factory({ local: 'export default "pi"' })).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ConfigError)
    expect(error).toHaveProperty('message', expect.stringContaining('factory.local.ts'))
    expect(error).toHaveProperty('message', expect.stringContaining('expected object'))
  })

  it('follows a team change the local file does not override', async () => {
    const local = `export default { adapters: { runner: { type: 'coder', local: true } } }`
    const team = TEAM.replace("name: 'App'", "name: 'Renamed'")
    expect((await loadConfig(factory({ local, team }))).project.name).toBe('Renamed')
  })

  it.each([
    { title: "a project.name, under the team's project key", local: `{ project: { name: 'X' } }`, key: 'project' },
    { title: 'adapters.forge', local: `{ adapters: { forge: { type: 'gitlab' } } }`, key: 'adapters.forge' },
    { title: 'pipeline', local: `{ pipeline: {} }`, key: 'pipeline' },
    { title: 'handoffs', local: `{ handoffs: {} }`, key: 'handoffs' },
    { title: 'an unknown key', local: `{ nope: 1 }`, key: 'nope' },
  ])('refuses $title, naming the key and the file', async ({ local, key }) => {
    const dir = factory({ local: `export default ${local}` })
    const error = await loadConfig(dir).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ConfigError)
    expect(error).toHaveProperty('message', expect.stringContaining(`"${key}" cannot be set locally`))
    expect(error).toHaveProperty('message', expect.stringContaining('factory.local.ts'))
  })

  it('validates the merged config, so a bad local value fails with the schema error', async () => {
    const local = `export default { adapters: { runner: { type: 'local', template: 'x' } } }`
    await expect(loadConfig(factory({ local }))).rejects.toThrow(
      /factory\.config\.ts and .*factory\.local\.ts: invalid config[\s\S]*template/,
    )
  })
})

describe('loadConfig with the workspace limit a launch hands over', () => {
  it('sets the runner’s limit from BERNARD_MAX_WORKSPACES', async () => {
    const config = await loadConfig(factory(), { BERNARD_MAX_WORKSPACES: '4' })
    expect(config.adapters.runner?.maxWorkspaces).toBe(4)
  })

  it('keeps the limit factory.local.ts sets over BERNARD_MAX_WORKSPACES', async () => {
    const local = `export default { adapters: { runner: { type: 'coder', maxWorkspaces: 3 } } }`
    const config = await loadConfig(factory({ local }), { BERNARD_MAX_WORKSPACES: '4' })
    expect(config.adapters.runner?.maxWorkspaces).toBe(3)
  })

  it('takes BERNARD_MAX_WORKSPACES when factory.local.ts sets the runner but not its limit', async () => {
    const local = `export default { adapters: { runner: { type: 'coder', local: true } } }`
    const config = await loadConfig(factory({ local }), { BERNARD_MAX_WORKSPACES: '4' })
    expect(config.adapters.runner?.maxWorkspaces).toBe(4)
  })

  it('keeps the default limit without BERNARD_MAX_WORKSPACES', async () => {
    const config = await loadConfig(factory(), {})
    expect(config.adapters.runner?.maxWorkspaces).toBe(6)
  })

  it('refuses a BERNARD_MAX_WORKSPACES that is no whole number', async () => {
    await expect(loadConfig(factory(), { BERNARD_MAX_WORKSPACES: '2.5' })).rejects.toThrow(
      'BERNARD_MAX_WORKSPACES: "2.5" is no whole number of workspaces',
    )
  })

  it('refuses a BERNARD_MAX_WORKSPACES below 2, as the config would', async () => {
    await expect(loadConfig(factory(), { BERNARD_MAX_WORKSPACES: '1' })).rejects.toThrow(
      /invalid config[\s\S]*adapters\.runner\.maxWorkspaces/,
    )
  })

  it('adds no runner to a config that sets none', async () => {
    const team = `export default { harness: 'claude-code', project: { name: 'App' }, adapters: { forge: { type: 'github' } } }`
    const config = await loadConfig(factory({ team }), { BERNARD_MAX_WORKSPACES: '4' })
    expect(config.adapters.runner).toBeUndefined()
  })
})

describe('loadConfig with a command step that names a script', () => {
  const team = `export default {
  harness: 'claude-code',
  project: { name: 'App' },
  models: { claudeCode: { fast: 'haiku' } },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' } },
}
`
  const withScript = `export default {
  pipelines: {
    default: {
      delivery: { graphs: { ticket: { start: 'lint', steps: { lint: { script: 'lint.sh', onPass: 'report' }, report: { prompt: 'Report.', onPass: 'DONE' } } } } },
    },
  },
}
`

  it('refuses a script that is not in the scripts folder', async () => {
    await expect(loadConfig(factory({ team, pipelines: withScript }))).rejects.toThrow(/script "lint.sh" not found/)
  })

  it('refuses a missing script of an upstream step, naming it', async () => {
    const pipelines = withScript
      .replace(
        'delivery: {',
        "upstream: { start: 'plan', steps: { plan: { script: 'plan.sh', onPass: 'tickets' }, tickets: { command: 'true', onPass: 'DELIVER' } } },\n    delivery: {",
      )
      .replace("script: 'lint.sh'", "command: 'true'")
    await expect(loadConfig(factory({ team, pipelines }))).rejects.toThrow(
      /pipeline "default" upstream step "plan": script "plan.sh" not found/,
    )
  })

  it('refuses a missing script of the tickets step, naming it', async () => {
    const pipelines = withScript
      .replace(
        'delivery: {',
        "upstream: { start: 'tickets', steps: { tickets: { script: 'tickets.sh', onPass: 'DELIVER' } } },\n    delivery: {",
      )
      .replace("script: 'lint.sh'", "command: 'true'")
    await expect(loadConfig(factory({ team, pipelines }))).rejects.toThrow(
      /pipeline "default" upstream step "tickets": script "tickets.sh" not found/,
    )
  })

  it('refuses a missing script of a downstream step, naming it', async () => {
    const pipelines = withScript
      .replace(
        'delivery: {',
        "downstream: { start: 'publish', steps: { publish: { script: 'publish.sh', onPass: 'report' }, report: { prompt: 'Report.', onPass: 'DONE' } } },\n    delivery: {",
      )
      .replace("script: 'lint.sh'", "command: 'true'")
    await expect(loadConfig(factory({ team, pipelines }))).rejects.toThrow(
      /pipeline "default" downstream step "publish": script "publish.sh" not found/,
    )
  })

  it('refuses a missing script of a segment step, naming it', async () => {
    const pipelines = withScript
      .replace("script: 'lint.sh'", "command: 'true'")
      .replace(
        '  pipelines: {',
        "  segments: { check: { start: 'lint', exits: ['ok'], steps: { lint: { script: 'seg.sh', onPass: 'ok' } } } },\n  pipelines: {",
      )
    await expect(loadConfig(factory({ team, pipelines }))).rejects.toThrow(
      /segment "check" step "lint": script "seg.sh" not found/,
    )
  })

  it('refuses a script that is not executable', async () => {
    const dir = factory({ team, pipelines: withScript })
    mkdirSync(join(dir, 'scripts'))
    writeFileSync(join(dir, 'scripts', 'lint.sh'), '#!/bin/sh\n', { mode: 0o644 })
    await expect(loadConfig(dir)).rejects.toThrow(/script "lint.sh" is not executable/)
  })

  it('loads a script that is executable', async () => {
    const dir = factory({ team, pipelines: withScript })
    mkdirSync(join(dir, 'scripts'))
    writeFileSync(join(dir, 'scripts', 'lint.sh'), '#!/bin/sh\n')
    chmodSync(join(dir, 'scripts', 'lint.sh'), 0o755)
    await expect(loadConfig(dir)).resolves.toBeDefined()
  })
})

describe('loadConfig with the pipelines in their own file', () => {
  const Pipelines = `import { definePipelines } from '@theodo/bernard/config'
export default definePipelines({ pipelines: { feature: { upstream: { start: 'plan', steps: { plan: { prompt: 'Plan.', onPass: 'tickets' }, tickets: { prompt: 'Cut the tickets.', onPass: 'DELIVER' } } } } } })
`

  it('resolves the pipelines of .factory/pipelines.ts as the config would hold them', async () => {
    const config = await loadConfig(factory({ pipelines: Pipelines }))
    expect(Object.keys(config.pipelines)).toEqual(['feature', 'optimise', 'maintenance'])
    expect(config.pipelines.feature?.upstream.steps.plan).toMatchObject({ onPass: 'tickets' })
    expect(config.defaultPipeline).toBeUndefined()
    const { pipelines: _split, defaultPipeline: _chosen, ...setup } = config
    const { pipelines: _core, defaultPipeline: _default, ...alone } = await loadConfig(factory())
    expect(setup).toEqual(alone)
  })

  it("applies the core's default pipeline without a pipelines file", async () => {
    const config = await loadConfig(factory())
    expect(Object.keys(config.pipelines)).toEqual(['default', 'optimise', 'maintenance'])
    expect(config.defaultPipeline).toBe('default')
  })

  it('takes the default pipeline the config names from the pipelines file', async () => {
    const team = TEAM.replace("project: { name: 'App' },", "project: { name: 'App' },\n  defaultPipeline: 'feature',")
    expect((await loadConfig(factory({ team, pipelines: Pipelines }))).defaultPipeline).toBe('feature')
  })

  it.each(['pipelines', 'segments', 'handoffs'])(
    'refuses %s in factory.config.ts, naming the file they belong in',
    async (key) => {
      const team = TEAM.replace("project: { name: 'App' },", `project: { name: 'App' },\n  ${key}: {},`)
      const error = await loadConfig(factory({ team, pipelines: Pipelines })).catch((e: unknown) => e)
      expect(error).toBeInstanceOf(ConfigError)
      expect(error).toHaveProperty('message', expect.stringMatching(`factory\\.config\\.ts: "${key}" cannot be set`))
      expect(error).toHaveProperty('message', expect.stringMatching(/declare them in .*\.factory\/pipelines\.ts/))
    },
  )

  it('takes the segments and the handoffs of the pipelines file', async () => {
    const pipelines = `import { definePipelines, z } from '@theodo/bernard/config'
export default definePipelines({
  pipelines: { feature: { delivery: { graphs: { ticket: { start: 'check', steps: { check: { segment: 'check', exits: { ok: 'report' } }, report: { prompt: 'Report.', onPass: 'DONE' } } } } } } },
  segments: { check: { start: 'lint', exits: ['ok'], steps: { lint: { prompt: 'Lint.', onPass: 'ok', handoff: 'lint' } } } },
  handoffs: { lint: { warnings: z.int() } },
})
`
    const config = await loadConfig(factory({ pipelines }))
    expect(config.segments.check?.start).toBe('lint')
    expect(Object.keys(config.handoffs)).toEqual(['lint'])
  })

  it('refuses a key of the pipelines file that is not pipelines, segments or handoffs', async () => {
    await expect(
      loadConfig(factory({ pipelines: `export default { pipelines: { feature: {} }, defaultPipeline: 'feature' }` })),
    ).rejects.toThrow(/pipelines\.ts: "defaultPipeline" cannot be set in the pipelines file/)
  })

  it('names the pipelines file, and not the config, for an invalid pipeline', async () => {
    const error = await loadConfig(
      factory({ pipelines: `export default { pipelines: { feature: { maxCrashes: 'two' } } }` }),
    ).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ConfigError)
    expect(error).toHaveProperty('message', expect.stringMatching(/^\S*pipelines\.ts: invalid pipelines\n/))
    expect(error).toHaveProperty('message', expect.stringContaining('at pipelines.feature.maxCrashes'))
    expect(error).toHaveProperty('message', expect.not.stringContaining('factory.config.ts'))
  })

  it('names the config for a default pipeline the pipelines file does not declare', async () => {
    const team = TEAM.replace("project: { name: 'App' },", "project: { name: 'App' },\n  defaultPipeline: 'bugfix',")
    await expect(loadConfig(factory({ team, pipelines: Pipelines }))).rejects.toThrow(
      /factory\.config\.ts: invalid config[\s\S]*"bugfix" is not a declared pipeline/,
    )
  })

  it('refuses a pipelines file that declares no pipeline', async () => {
    await expect(loadConfig(factory({ pipelines: 'export default {}\n' }))).rejects.toThrow(
      /pipelines\.ts: declare at least one pipeline/,
    )
    await expect(loadConfig(factory({ pipelines: 'export default { pipelines: {} }\n' }))).rejects.toThrow(
      /pipelines\.ts: invalid pipelines\n[\s\S]*declare at least one pipeline/,
    )
  })

  it('names the pipelines file for an invalid segment', async () => {
    const pipelines = `export default { pipelines: { feature: {} }, segments: { check: { start: 'lint', exits: [], steps: {} } } }`
    await expect(loadConfig(factory({ pipelines }))).rejects.toThrow(
      /^\S*pipelines\.ts: invalid pipelines\n[\s\S]*segments\.check/,
    )
  })
})

describe('loadConfig with prompts', () => {
  const withSkills = (skills: string) =>
    TEAM.replace(
      'export default {',
      `import { definePrompt, z } from '@theodo/bernard/config'
import { coreReviewers, report } from '@theodo/bernard/prompts'
const triage = definePrompt(z.strictObject({ label: z.string() }), ({ label }) => \`Triage \${label}.\`)
export default {
  skills: ${skills},`,
    )

  it('loads the core prompts a config imports, as prompts the CLI recognises', async () => {
    const config = await loadConfig(
      factory({
        team: withSkills(
          "{ report: { description: 'Reports.', prompt: report(), subagents: coreReviewers }, triage: { description: 'Triages.', prompt: triage({ label: 'bug' }) } }",
        ),
      }),
    )
    expect(isPrompt(config.skills.report?.prompt)).toBe(true)
    expect(config.skills.triage?.prompt).toHaveProperty('params', { label: 'bug' })
    expect(config.skills.report?.subagents?.map(({ name }) => name)).toEqual([
      'review-quality',
      'review-security-bugs',
      'review-tests',
    ])
  })

  it('names the config file when a prompt refuses its params', async () => {
    const error = await loadConfig(
      factory({ team: withSkills("{ triage: { description: 'Triages.', prompt: triage({ label: 7 }) } }") }),
    ).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ConfigError)
    expect(error).toHaveProperty('message', expect.stringMatching(/factory\.config\.ts: cannot load\n/))
    expect(error).toHaveProperty('message', expect.stringContaining('expected string, received number'))
    expect(error).toHaveProperty('message', expect.stringContaining('→ at label'))
  })

  it('names the config file and the slot when a required slot is left unfilled', async () => {
    const team = TEAM.replace(
      'export default {',
      `import { defineSlots, required } from '@theodo/bernard/config'
export default {
  ownSlots: defineSlots({ release: { notes: required() } }),`,
    )
    await expect(loadConfig(factory({ team }))).rejects.toThrow(
      /factory\.config\.ts: invalid config\n.*release\.notes: required, and not filled/,
    )
  })
})

describe('loadConfig with the files of an overlay', () => {
  const named = (name: string) => TEAM.replace("name: 'App'", `name: '${name}'`)

  it('says where it looked when there is no config', async () => {
    const dir = tempFolder('bernard-config-')
    await expect(loadConfig(dir)).rejects.toThrow(
      new ConfigError(`no factory config found in ${dir} (expected factory.config.ts)`),
    )
  })

  it('takes the config of the first extension it knows, TypeScript before JavaScript', async () => {
    const dir = factory({ team: named('mjs') })
    renameSync(join(dir, 'factory.config.ts'), join(dir, 'factory.config.mjs'))
    expect((await loadConfig(dir)).project.name).toBe('mjs')
    for (const ext of ['js', 'mts', 'ts']) {
      writeFileSync(join(dir, `factory.config.${ext}`), named(ext))
      expect((await loadConfig(dir)).project.name).toBe(ext)
    }
  })

  it('imports a file of each extension that uses the factory, under its own name, a .js one or none', async () => {
    const prompt = (name: string) =>
      `import { definePrompt, z } from '@theodo/bernard/config'\nexport const ${name} = definePrompt(z.strictObject({}), () => 'From ${name}.')\n`
    const dir = factory({
      team: `import { ts } from './ts.js'
import { mts } from './mts'
import { js } from './js.js'
import { mjs } from './mjs.mjs'
${TEAM.replace('export default {', "export default {\n  skills: Object.fromEntries([['ts', ts], ['mts', mts], ['js', js], ['mjs', mjs]].map(([name, prompt]) => [name, { description: 'Runs.', prompt: prompt() }])),")}`,
    })
    for (const ext of ['ts', 'mts', 'js', 'mjs']) {
      writeFileSync(join(dir, `${ext}.${ext}`), prompt(ext))
    }
    const { skills } = await loadConfig(dir)
    expect(Object.values(skills).map((skill) => isPrompt(skill.prompt))).toEqual([true, true, true, true])
  })

  it('refuses a pipelines file that does not export an object, naming the file', async () => {
    await expect(loadConfig(factory({ pipelines: `export default 'feature'` }))).rejects.toThrow(
      /pipelines\.ts: export default definePipelines\(/,
    )
  })

  it('refuses two skills that launch different subagents of one name', async () => {
    const skill = (prompt: string) =>
      `{ description: 'Reviews.', prompt: 'Review.', subagents: [defineAgent({ name: 'reviewer', description: 'Reviews.', model: 'fast', prompt: '${prompt}' })] }`
    const team = TEAM.replace(
      'export default {',
      `import { defineAgent } from '@theodo/bernard/config'\nexport default {\n  skills: { a: ${skill('One.')}, b: ${skill('Two.')} },`,
    )
    const error = await loadConfig(factory({ team })).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ConfigError)
    expect(error).toHaveProperty('message', expect.stringContaining('a different subagent named "reviewer"'))
  })
})
