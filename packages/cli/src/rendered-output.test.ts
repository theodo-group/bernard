import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ConfigError } from '#cli/config.ts'
import { sync } from './sync/sync.ts'

function write(root: string, files: Record<string, string>) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
  }
}

const skill = (name: string, { body, frontmatter = '' }: { body: string; frontmatter?: string }) =>
  `---\nname: ${name}\ndescription: Does ${name}.\n${frontmatter}---\n\n${body}\n`

const stepSkill = (name: string, body: string) => skill(name, { body, frontmatter: 'disable-model-invocation: true\n' })

const CONFIG_MODULE = fileURLToPath(new URL('../../contracts/src/config.ts', import.meta.url))

const config = (fields = '') =>
  `export default { harness: 'claude-code', project: { name: 'Acme' }, adapters: { forge: { type: 'github' } }${fields && `, ${fields}`} }\n`

const pipelinesOf = (pipelines: string, fields = '') =>
  `import { z } from '${CONFIG_MODULE}'\nexport default { pipelines: ${pipelines}${fields && `, ${fields}`} }\n`

const graphOf = (review: string, fields = '') =>
  pipelinesOf(
    `{ main: { delivery: { graphs: { ticket: { start: 'review', steps: { review: ${review}, report: { onPass: 'DONE' } } } } } } }`,
    fields,
  )

const HANDOFF = `handoffs: { verdict: { verdict: z.enum(['approved', 'changes']) } }`

const GRAPH = graphOf(`{ onPass: 'report', handoff: 'verdict' }`, HANDOFF)

const BARE_GRAPH = graphOf(`{ onPass: 'report' }`)

const PLAIN = config()

function setup(text = PLAIN, pipelines = GRAPH) {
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

describe('sync', () => {
  it('fails on a delivery step whose skill neither the core nor the overlay has', async () => {
    const { coreDir, cwd } = setup(
      PLAIN,
      pipelinesOf(
        `{ main: { delivery: { graphs: { ticket: { start: 'review', steps: { review: { onPass: 'merge' }, merge: { onPass: 'report' }, report: { onPass: 'DONE' } } } } } } }`,
      ),
    )
    await expect(sync({ cwd, coreDir })).rejects.toThrow('delivery step "merge" runs the skill "merge"')
    write(cwd, { '.factory/skills/merge/SKILL.md': stepSkill('merge', 'Merge.') })
    expect((await sync({ cwd, coreDir })).written).toContain('.claude/skills/merge/SKILL.md')
  })

  it('does not look for a skill named after a parallel step', async () => {
    const parallel = pipelinesOf(
      `{ main: { delivery: { graphs: { ticket: { start: 'checks', steps: { checks: { parallel: ['optimise', 'review'], onPass: 'report' }, optimise: {}, review: {}, report: { onPass: 'DONE' } } } } } } }`,
    )
    const { coreDir, cwd } = setup(PLAIN, parallel)
    await expect(sync({ cwd, coreDir })).resolves.toBeDefined()
  })

  describe('the skill of an upstream step', () => {
    const Tickets = `tickets: { onPass: 'DELIVER' }`
    const withUpstream = (start: string, steps: string) =>
      pipelinesOf(
        `{ main: { upstream: { start: '${start}', steps: { ${steps} } }, delivery: { graphs: { ticket: { start: 'review', steps: { review: { onPass: 'report' }, report: { onPass: 'DONE' } } } } } } }`,
      )

    it('refuses a skill neither the core nor the overlay has, naming the pipeline, the step and the skill', async () => {
      const { coreDir, cwd } = setup(
        PLAIN,
        withUpstream('scope', `scope: { skill: 'scoping', onPass: 'tickets' }, ${Tickets}`),
      )
      const refusal = sync({ cwd, coreDir })
      await expect(refusal).rejects.toThrow(ConfigError)
      await expect(refusal).rejects.toThrow(
        'upstream step "scope" of the pipeline "main" runs the skill "scoping", which neither the core nor .factory/ has',
      )
    })

    it('accepts a skill from the overlay and a skill from the core', async () => {
      const { coreDir, cwd } = setup(
        PLAIN,
        withUpstream(
          'scope',
          `scope: { skill: 'scoping', onPass: 'spec' }, spec: { skill: 'drafting', onPass: 'tickets' }, ${Tickets}`,
        ),
      )
      write(cwd, { '.factory/skills/scoping/SKILL.md': skill('scoping', { body: 'Scope.' }) })
      expect((await sync({ cwd, coreDir })).written).toContain('.claude/skills/scoping/SKILL.md')
    })

    it('refuses a declared tickets step whose skill is missing', async () => {
      const { coreDir, cwd } = setup(
        PLAIN,
        withUpstream('tickets', `tickets: { skill: 'bugfix-tickets', onPass: 'DELIVER' }`),
      )
      await expect(sync({ cwd, coreDir })).rejects.toThrow(
        'upstream step "tickets" of the pipeline "main" runs the skill "bugfix-tickets"',
      )
    })

    it('runs the core tickets skill for a tickets step that names no skill', async () => {
      const { coreDir, cwd } = setup(PLAIN, withUpstream('tickets', Tickets))
      await sync({ cwd, coreDir })
      rmSync(join(coreDir, 'skills/tickets'), { recursive: true })
      await expect(sync({ cwd, coreDir })).rejects.toThrow(
        'upstream step "tickets" of the pipeline "main" runs the skill "tickets"',
      )
    })

    it('does not require the core tickets skill of a pipeline whose tickets step has its own', async () => {
      const { coreDir, cwd } = setup(
        PLAIN,
        withUpstream('tickets', `tickets: { skill: 'bugfix-tickets', onPass: 'DELIVER' }`),
      )
      write(cwd, { '.factory/skills/bugfix-tickets/SKILL.md': skill('bugfix-tickets', { body: 'Tickets.' }) })
      rmSync(join(coreDir, 'skills/tickets'), { recursive: true })
      await expect(sync({ cwd, coreDir })).resolves.toBeDefined()
    })

    it('does not check the tickets skill of a pipeline whose tickets step is a command', async () => {
      const { coreDir, cwd } = setup(
        PLAIN,
        withUpstream('tickets', `tickets: { command: 'make tickets', onPass: 'DELIVER' }`),
      )
      rmSync(join(coreDir, 'skills/tickets'), { recursive: true })
      await expect(sync({ cwd, coreDir })).resolves.toBeDefined()
    })

    it('does not look for a skill named after a gate, a command step or a parallel step', async () => {
      const { coreDir, cwd } = setup(
        PLAIN,
        withUpstream(
          'spec',
          `spec: { skill: 'drafting', onPass: 'spec-review' }, 'spec-review': { gate: true, onPass: 'audit', onChanges: 'spec' }, audit: { command: 'pnpm audit', onPass: 'checks' }, checks: { parallel: ['drafting', 'tickets-lane'], onPass: 'tickets' }, drafting: {}, 'tickets-lane': { command: 'true' }, ${Tickets}`,
        ),
      )
      await expect(sync({ cwd, coreDir })).resolves.toBeDefined()
    })

    it('accepts an interactive step with no skill', async () => {
      const { coreDir, cwd } = setup(
        PLAIN,
        withUpstream('plan', `plan: { interactive: true, onPass: 'tickets' }, ${Tickets}`),
      )
      await expect(sync({ cwd, coreDir })).resolves.toBeDefined()
    })

    it('refuses an interactive step with a missing explicit skill', async () => {
      const { coreDir, cwd } = setup(
        PLAIN,
        withUpstream('plan', `plan: { interactive: true, skill: 'planning', onPass: 'tickets' }, ${Tickets}`),
      )
      await expect(sync({ cwd, coreDir })).rejects.toThrow(
        'upstream step "plan" of the pipeline "main" runs the skill "planning"',
      )
    })

    it('refuses a step with no skill when no skill is named after its id', async () => {
      const { coreDir, cwd } = setup(PLAIN, withUpstream('scope', `scope: { onPass: 'tickets' }, ${Tickets}`))
      await expect(sync({ cwd, coreDir })).rejects.toThrow(
        'upstream step "scope" of the pipeline "main" runs the skill "scope"',
      )
    })

    it('does not require disable-model-invocation of an upstream skill', async () => {
      const { coreDir, cwd } = setup(
        PLAIN,
        withUpstream('scope', `scope: { skill: 'drafting', onPass: 'tickets' }, ${Tickets}`),
      )
      await expect(sync({ cwd, coreDir })).resolves.toBeDefined()
    })
  })

  it('checks the skill a segment runs when only the second pipeline calls it', async () => {
    const segment = `{ start: 'merge', exits: ['merged'], steps: { merge: { onPass: 'merged' } } }`
    const plain = `{ delivery: { graphs: { ticket: { start: 'review', steps: { review: { onPass: 'report' }, report: { onPass: 'DONE' } } } } } }`
    const calling = `{ delivery: { graphs: { ticket: { start: 'review', steps: { review: { onPass: 'shared' }, shared: { segment: 'shared', exits: { merged: 'report' } }, report: { onPass: 'DONE' } } } } } }`
    const { coreDir, cwd } = setup(
      PLAIN,
      pipelinesOf(`{ one: ${plain}, two: ${calling} }`, `segments: { shared: ${segment} }`),
    )
    // A skill the model can invoke is refused for a delivery step: only the second pipeline's segment call runs it.
    write(cwd, { '.factory/skills/merge/SKILL.md': skill('merge', { body: 'Merge.' }) })
    await expect(sync({ cwd, coreDir })).rejects.toThrow('delivery step "shared--merge" runs the skill "merge"')
  })

  it('refuses a skill a step of any pipeline runs that nothing provides', async () => {
    const plain = `{ delivery: { graphs: { ticket: { start: 'review', steps: { review: { onPass: 'report' }, report: { onPass: 'DONE' } } } } } }`
    const missing = `{ delivery: { graphs: { ticket: { start: 'merge', steps: { merge: { onPass: 'report' }, report: { onPass: 'DONE' } } } } } }`
    const { coreDir, cwd } = setup(PLAIN, pipelinesOf(`{ one: ${plain}, two: ${missing} }`))
    await expect(sync({ cwd, coreDir })).rejects.toThrow('delivery step "merge" runs the skill "merge"')
  })

  it('checks the skills of the steps of a segment', async () => {
    const segment = `{ start: 'merge', exits: ['merged'], steps: { merge: { onPass: 'merged' } } }`
    const graph = `{ steps: { review: { onPass: 'shared' }, shared: { segment: 'shared', exits: { merged: 'report' } }, report: { onPass: 'DONE' } } }`
    const { coreDir, cwd } = setup(
      PLAIN,
      pipelinesOf(
        `{ main: { delivery: { graphs: { ticket: { start: 'review', ...${graph} } } } } }`,
        `segments: { shared: ${segment} }`,
      ),
    )
    await expect(sync({ cwd, coreDir })).rejects.toThrow('delivery step "shared--merge" runs the skill "merge"')
    write(cwd, { '.factory/skills/merge/SKILL.md': skill('merge', { body: 'Merge.' }) })
    await expect(sync({ cwd, coreDir })).rejects.toThrow(
      'delivery step "shared--merge" runs the skill "merge", which the model can invoke',
    )
  })

  it('fails on a delivery step whose skill the model can invoke', async () => {
    const { coreDir, cwd } = setup()
    write(coreDir, {
      'skills/review/SKILL.md': skill('review', { body: 'Review.', frontmatter: 'disable-model-invocation: false\n' }),
    })
    await expect(sync({ cwd, coreDir })).rejects.toThrow(
      'delivery step "review" runs the skill "review", which the model can invoke',
    )
  })

  it('fails on every agent whose tier its harness does not map, in one error', async () => {
    const { coreDir, cwd } = setup(
      config(`models: { copilot: { fast: 'gpt-5-mini' } }`).replace('claude-code', 'copilot'),
    )
    write(coreDir, {
      'agents/reviewer.md': '---\nname: reviewer\ndescription: Reviews.\nmodel: deep\n---\n\nPrompt.\n',
      'agents/tester.md': '---\nname: tester\ndescription: Tests.\nmodel: balanced\n---\n\nPrompt.\n',
    })
    await expect(sync({ cwd, coreDir })).rejects.toThrow(
      [
        'agents.reviewer.model: "deep" has no model in models.copilot',
        'agents.tester.model: "balanced" has no model in models.copilot',
      ].join('\n'),
    )
    await expect(sync({ cwd, coreDir, check: true })).rejects.toThrow(ConfigError)
  })

  describe('handoffs', () => {
    const warning =
      'step `review` answers with the default `{ summary }`: no handoff is named `review`, and the next steps get only prose'

    it('warns per step that has no handoff of its name and names none', async () => {
      const { coreDir, cwd } = setup(
        PLAIN,
        pipelinesOf(
          `{ main: { delivery: { graphs: { ticket: { start: 'review', steps: { review: { onPass: 'again' }, again: { skill: 'review', onPass: 'report' }, report: { onPass: 'DONE' } } } } } } }`,
        ),
      )
      expect((await sync({ cwd, coreDir })).warnings).toEqual([
        warning,
        'step `again` answers with the default `{ summary }`: no handoff is named `again`, and the next steps get only prose',
      ])
    })

    it('is silenced by a handoff the step names, or one of its own name', async () => {
      const unnamed = setup(PLAIN, BARE_GRAPH)
      expect((await sync(unnamed)).warnings).toEqual([warning])
      expect((await sync(setup())).warnings).toEqual([])
      expect(
        (await sync(setup(PLAIN, graphOf(`{ onPass: 'report' }`, `handoffs: { review: { verdict: z.string() } }`))))
          .warnings,
      ).toEqual([])
    })

    it('gives a step running an overlay skill the core handoff it names', async () => {
      const { coreDir, cwd } = setup(
        PLAIN,
        pipelinesOf(
          `{ main: { delivery: { graphs: { ticket: { start: 'check', steps: { check: { skill: 'review', onPass: 'report', handoff: 'validate' }, report: { onPass: 'DONE' } } } } } } }`,
        ),
      )
      expect((await sync({ cwd, coreDir })).warnings).toEqual([])
    })

    it('fails on a step that names a handoff that does not exist', async () => {
      const { coreDir, cwd } = setup(PLAIN, graphOf(`{ onPass: 'report', handoff: 'verdcit' }`))
      await expect(sync({ cwd, coreDir })).rejects.toThrow('"verdcit" is not a handoff')
    })

    it('fails on a scope declared for a step that does not exist', async () => {
      const { coreDir, cwd } = setup(
        PLAIN,
        pipelinesOf(
          `{ main: { scopes: { reveiw: { write: ['src/**'] } }, delivery: { graphs: { ticket: { start: 'review', steps: { review: { onPass: 'report' }, report: { onPass: 'DONE' } } } } } } }`,
        ),
      )
      await expect(sync({ cwd, coreDir })).rejects.toThrow('"reveiw" is not a step of this pipeline')
    })

    it('fails on a core field declared again', async () => {
      const { coreDir, cwd } = setup(
        PLAIN,
        pipelinesOf(
          `{ main: { delivery: { graphs: { ticket: { start: 'validate', steps: { validate: { onPass: 'report', handoff: 'validate' }, report: { onPass: 'DONE' } } } } } } }`,
          `handoffs: { validate: { checks: z.unknown() } }`,
        ),
      )
      await expect(sync({ cwd, coreDir })).rejects.toThrow('handoffs.validate.checks')
    })
  })
})
