import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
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
    `{ main: { delivery: { graphs: { ticket: { start: 'review', steps: { review: ${review}, report: { prompt: 'Report.', onPass: 'DONE' } } } } } } }`,
    fields,
  )

const HANDOFF = `handoffs: { verdict: { verdict: z.enum(['approved', 'changes']) } }`

const GRAPH = graphOf(`{ prompt: 'Review.', onPass: 'report', handoff: 'verdict' }`, HANDOFF)

const BARE_GRAPH = graphOf(`{ prompt: 'Review.', onPass: 'report' }`)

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
          `{ main: { delivery: { graphs: { ticket: { start: 'review', steps: { review: { prompt: 'Review.', onPass: 'again' }, again: { prompt: 'Review again.', onPass: 'report' }, report: { prompt: 'Report.', onPass: 'DONE' } } } } } } }`,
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
      const { coreDir, cwd } = setup(
        PLAIN,
        pipelinesOf(
          `{ main: { delivery: { graphs: { ticket: { start: 'check', steps: { check: { prompt: 'Check.', onPass: 'report', handoff: 'validate' }, report: { prompt: 'Report.', onPass: 'DONE' } } } } } } }`,
        ),
      )
      expect((await sync({ cwd, coreDir })).warnings).toEqual([])
    })

    it('fails on a step that names a handoff that does not exist', async () => {
      const { coreDir, cwd } = setup(PLAIN, graphOf(`{ prompt: 'Review.', onPass: 'report', handoff: 'verdcit' }`))
      await expect(sync({ cwd, coreDir })).rejects.toThrow('"verdcit" is not a handoff')
    })

    it('fails on a scope declared for a step that does not exist', async () => {
      const { coreDir, cwd } = setup(
        PLAIN,
        pipelinesOf(
          `{ main: { scopes: { reveiw: { write: ['src/**'] } }, delivery: { graphs: { ticket: { start: 'review', steps: { review: { prompt: 'Review.', onPass: 'report' }, report: { prompt: 'Report.', onPass: 'DONE' } } } } } } }`,
        ),
      )
      await expect(sync({ cwd, coreDir })).rejects.toThrow('"reveiw" is not a step of this pipeline')
    })

    it('fails on a core field declared again', async () => {
      const { coreDir, cwd } = setup(
        PLAIN,
        pipelinesOf(
          `{ main: { delivery: { graphs: { ticket: { start: 'validate', steps: { validate: { prompt: 'Validate.', onPass: 'report', handoff: 'validate' }, report: { prompt: 'Report.', onPass: 'DONE' } } } } } } }`,
          `handoffs: { validate: { checks: z.unknown() } }`,
        ),
      )
      await expect(sync({ cwd, coreDir })).rejects.toThrow('handoffs.validate.checks')
    })
  })
})
