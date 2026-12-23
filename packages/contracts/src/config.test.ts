import { describe, expect, expectTypeOf, it } from 'vitest'
import { agentStep, CORE_REVIEWERS, coreStep, recorded } from '#contracts-test/agent.ts'
import {
  agent,
  baseBranchesOf,
  DEFAULT_RUNS_BRANCH,
  defineAgent,
  defineConfig,
  definePrompt,
  defineSlots,
  factoryConfigSchema,
  fillSlots,
  interactive,
  required,
  z,
} from './config.ts'
import type { FactoryConfigInput } from './config-input.ts'
import { DEFAULT_SEGMENTS } from './default-segments.ts'
import type { PipelinesInput } from './pipeline-input.ts'
import type { SlotDeclaration } from './prompt/slots.ts'

const ConfigSchema = factoryConfigSchema({
  'claude-code': ['.claude/**'],
  pi: ['.pi/**'],
  copilot: ['.github/agents/**', '.github/skills/**'],
})

const maintenanceGraph = (step: string) => ({
  description: expect.any(String),
  start: step,
  maxFailures: 2,
  steps: {
    [step]: coreStep({ handoff: 'implement', onPass: 'code-review', onExhausted: 'BLOCK' }),
    'code-review': coreStep({
      subagents: CORE_REVIEWERS,
      onPass: 'ready-for-review',
      onFail: 'apply-review',
      onExhausted: 'ready-for-review',
    }),
    'apply-review': coreStep({ onPass: 'code-review', onExhausted: 'BLOCK' }),
    'ready-for-review': { segment: 'ready-for-review', exits: { ready: 'DONE' } },
  },
})

describe('the config', () => {
  it('refuses a config without its forge', () => {
    const parsed = ConfigSchema.safeParse({ harness: 'pi', project: { name: 'Acme' } })
    expect(parsed.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['adapters'])
    const empty = ConfigSchema.safeParse({ harness: 'pi', project: { name: 'Acme' }, adapters: {} })
    expect(empty.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['adapters.forge'])
  })

  it.each([
    [{ type: 'gitlab' }, { type: 'gitlab', host: 'gitlab.com', waitForPushChecks: true }],
    [
      { type: 'gitlab', host: 'gitlab.example.com' },
      { type: 'gitlab', host: 'gitlab.example.com', waitForPushChecks: true },
    ],
    [{ type: 'azure-devops' }, { type: 'azure-devops', waitForPushChecks: true }],
    [{ type: 'github' }, { type: 'github', waitForPushChecks: true }],
    [
      { type: 'github', waitForPushChecks: false },
      { type: 'github', waitForPushChecks: false },
    ],
  ])('reads the forge %o as %o', (forge, parsed) => {
    expect(
      ConfigSchema.parse({ harness: 'pi', project: { name: 'Acme' }, adapters: { forge } }).adapters.forge,
    ).toEqual(parsed)
  })

  it('refuses a forge it has no adapter for', () => {
    expect(
      ConfigSchema.safeParse({
        harness: 'pi',
        project: { name: 'Acme' },
        adapters: { forge: { type: 'bitbucket' } },
      }).success,
    ).toBe(false)
  })

  const withRecords = (records: unknown, pipelines?: unknown) =>
    ConfigSchema.safeParse({
      harness: 'pi',
      project: { name: 'Acme' },
      adapters: { forge: { type: 'github' }, records },
      ...(pipelines === undefined ? {} : { pipelines }),
    })

  it('keeps a named records branch', () => {
    expect(withRecords({ type: 'branch', branch: 'data/records' }).data?.adapters.records).toEqual({
      type: 'branch',
      branch: 'data/records',
    })
  })

  it('gives the records branch its default when the adapter names none', () => {
    expect(withRecords({ type: 'branch' }).data?.adapters.records).toEqual({
      type: 'branch',
      branch: 'bernard/records',
    })
  })

  it.each(['main', 'main/records', 'feat', 'feat/records', 'ticket', 'ticket/records'])(
    'refuses %s as the records branch: it holds code or sits beside it',
    (branch) => {
      const parsed = withRecords({ type: 'branch', branch })
      expect(parsed.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['adapters.records.branch'])
    },
  )

  it('refuses the base branch a pipeline declares as the records branch', () => {
    const parsed = withRecords({ type: 'branch', branch: 'develop' }, { default: { baseBranch: 'develop' } })
    expect(parsed.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['adapters.records.branch'])
  })

  it('refuses a records branch whose base branch would sit under it', () => {
    const parsed = withRecords({ type: 'branch', branch: 'release' }, { default: { baseBranch: 'release/1.0' } })
    expect(parsed.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['adapters.records.branch'])
  })

  it.each(['records..old', 'records branch', 'records.lock', '/records', 'records/', 'records@{1}', '.records'])(
    'refuses %s as the records branch: git takes no such name',
    (branch) => {
      const parsed = withRecords({ type: 'branch', branch })
      expect(parsed.error?.issues.map((issue) => issue.message)).toEqual([
        `"${branch}" is not a name git takes for a branch`,
      ])
    },
  )

  it('refuses an empty records branch', () => {
    expect(withRecords({ type: 'branch', branch: '' }).error?.issues.map((issue) => issue.path.join('.'))).toEqual([
      'adapters.records.branch',
    ])
  })

  describe('branches', () => {
    const withBranches = (branches: unknown, records?: unknown) =>
      ConfigSchema.safeParse({
        harness: 'pi',
        project: { name: 'Acme' },
        adapters: { forge: { type: 'github' }, ...(records === undefined ? {} : { records }) },
        branches,
      })

    it('default to feat/{feature}-{slug} and ticket/{feature}-{ticket} when the config sets no branches', () => {
      const parsed = ConfigSchema.parse({
        harness: 'pi',
        project: { name: 'Acme' },
        adapters: { forge: { type: 'github' } },
      })
      expect(parsed.branches).toEqual({ feature: 'feat/{feature}-{slug}', ticket: 'ticket/{feature}-{ticket}' })
    })

    it('keep the templates a project sets, the other one defaulting', () => {
      expect(withBranches({ ticket: 'feat/{feature}.{ticket}' }).data?.branches).toEqual({
        feature: 'feat/{feature}-{slug}',
        ticket: 'feat/{feature}.{ticket}',
      })
    })

    it.each([
      { kind: 'feature', template: 'feat/{slug}', message: 'must hold {feature} once' },
      { kind: 'feature', template: 'feat/{feature}', message: 'must end with {slug}' },
      { kind: 'feature', template: 'feat/{slug}-{feature}', message: 'must end with {slug}' },
      { kind: 'feature', template: 'feat/{feature}-{feature}-{slug}', message: 'must hold {feature} once' },
      { kind: 'feature', template: 'feat/{feature}-{slug}{slug}', message: 'must end with {slug}' },
      { kind: 'ticket', template: 'ticket/{ticket}', message: 'must hold {feature} once' },
      { kind: 'ticket', template: 'ticket/{feature}', message: 'must end with {ticket}' },
      { kind: 'ticket', template: 'ticket/{feature}-{ticket}-{ticket}', message: 'must end with {ticket}' },
    ])('refuse the $kind template $template', ({ kind, template, message }) => {
      const parsed = withBranches({ [kind]: template })
      expect(parsed.error?.issues.map((issue) => issue.path.join('.'))).toEqual([`branches.${kind}`])
      expect(parsed.error?.issues[0]?.message).toContain(message)
    })

    it.each([
      { kind: 'feature', template: 'feat/{feature} {slug}' },
      { kind: 'feature', template: 'feat/{feature}..{slug}' },
      { kind: 'ticket', template: 'ticket.lock/{feature}-{ticket}' },
      { kind: 'ticket', template: '/ticket/{feature}-{ticket}' },
    ])('refuse the $kind template $template: git takes no such name', ({ kind, template }) => {
      const parsed = withBranches({ [kind]: template })
      expect(parsed.error?.issues.map((issue) => issue.path.join('.'))).toEqual([`branches.${kind}`])
      expect(parsed.error?.issues[0]?.message).toContain('is not a name git takes for a branch')
    })

    it('refuse a feature template whose unnamed branch only is no name git takes', () => {
      const parsed = withBranches({ feature: 'feat/{feature}.lock-{slug}' })
      expect(parsed.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['branches.feature'])
      expect(parsed.error?.issues[0]?.message).toContain('renders "feat/372.lock", which is not a name git takes')
    })

    it('refuse a feature template whose unnamed branch is a folder of the named one, and say how to fix it', () => {
      const parsed = withBranches({ feature: 'feat/{feature}/{slug}' })
      expect(parsed.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['branches.feature'])
      expect(parsed.error?.issues[0]?.message).toContain(
        'renders the unnamed feature branch "feat/372" as a folder of the named one "feat/372/x"',
      )
      expect(parsed.error?.issues[0]?.message).toContain('other than "/"')
    })

    it('refuse a feature template with no separator before {slug}, and say how to fix it', () => {
      const parsed = withBranches({ feature: 'feat/{feature}{slug}' })
      expect(parsed.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['branches.feature'])
      expect(parsed.error?.issues[0]?.message).toContain('as the start of the named one "feat/372x"')
      expect(parsed.error?.issues[0]?.message).toContain('between {feature} and {slug}')
    })

    it('accept a feature template with a dot and a ticket template beside it', () => {
      expect(withBranches({ feature: 'feat/{feature}.{slug}', ticket: 'feat/{feature}-{ticket}' }).success).toBe(true)
    })

    it('refuse a ticket branch that matches the feature glob, and say how to fix it', () => {
      const parsed = withBranches({ ticket: 'feat/{feature}-{ticket}' })
      expect(parsed.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['branches.ticket'])
      expect(parsed.error?.issues[0]?.message).toContain("cannot be told from the feature's branch (feat/372-*)")
      expect(parsed.error?.issues[0]?.message).toContain('give the ticket branch a name apart')
    })

    it('refuse a ticket branch under the unnamed feature branch, and say how to fix it', () => {
      const parsed = withBranches({ ticket: 'feat/{feature}/{ticket}' })
      expect(parsed.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['branches.ticket'])
      expect(parsed.error?.issues[0]?.message).toContain('cannot sit beside the unnamed feature branch "feat/372"')
      expect(parsed.error?.issues[0]?.message).toContain('give the ticket branch a name apart')
    })

    it('refuse the same template for both kinds: a ticket branch cannot be told from a named feature branch', () => {
      const parsed = withBranches({ feature: 'feat/{feature}.{slug}', ticket: 'feat/{feature}.{ticket}' })
      expect(parsed.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['branches.ticket'])
      expect(parsed.error?.issues[0]?.message).toContain("cannot be told from the feature's branch")
    })

    it.each([
      {
        what: 'equal to',
        feature: 'x/{feature}/01-{slug}',
        ticket: 'x/{feature}/{ticket}',
        message: 'cannot be told from',
      },
      {
        what: 'a parent of',
        feature: 'x/{feature}/01/a-{slug}',
        ticket: 'x/{feature}/{ticket}',
        message: 'cannot sit beside the unnamed feature branch "x/372/01/a"',
      },
    ])('refuse a ticket branch $what the unnamed feature branch', ({ feature, ticket, message }) => {
      const parsed = withBranches({ feature, ticket })
      expect(parsed.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['branches.ticket'])
      expect(parsed.error?.issues[0]?.message).toContain(message)
    })

    it.each([
      { kind: 'feature', branches: { feature: 'main/{feature}-{slug}' }, base: 'main' },
      { kind: 'ticket', branches: { ticket: 'develop/{feature}.{ticket}' }, base: 'develop' },
    ])('refuse the $kind template under the base branch $base', ({ kind, branches, base }) => {
      const parsed = ConfigSchema.safeParse({
        harness: 'pi',
        project: { name: 'Acme' },
        adapters: { forge: { type: 'github' } },
        pipelines: { feature: { baseBranch: base } },
        branches,
      })
      expect(parsed.error?.issues.map((issue) => issue.path.join('.'))).toEqual([`branches.${kind}`])
      expect(parsed.error?.issues[0]?.message).toContain(`base branch "${base}"`)
    })

    const templatesInOtherFolders = { feature: 'work/{feature}-{slug}', ticket: 'tix/{feature}.{ticket}' }

    it.each(['work', 'work/records', 'tix/records'])(
      'refuse %s as the records branch under the leading folder of a template',
      (branch) => {
        const parsed = withBranches(templatesInOtherFolders, { type: 'branch', branch })
        expect(parsed.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['adapters.records.branch'])
      },
    )

    it('accept feat/records once no template leads with feat', () => {
      expect(withBranches(templatesInOtherFolders, { type: 'branch', branch: 'feat/records' }).success).toBe(true)
    })

    it('leave a template with no folder out of the records branch check', () => {
      const branches = { feature: '{feature}-{slug}', ticket: 'tix/{feature}.{ticket}' }
      expect(withBranches(branches, { type: 'branch', branch: '{feature}-{slug}' }).success).toBe(true)
    })

    it('leave a template whose leading folder is a placeholder out of the records branch check', () => {
      const branches = { feature: '{feature}/sub-{slug}', ticket: 'tix/{feature}.{ticket}' }
      expect(withBranches(branches, { type: 'branch', branch: '{feature}' }).success).toBe(true)
    })
  })

  it('accepts the mongodb records adapter with its database', () => {
    expect(withRecords({ type: 'mongodb', database: 'bernard' }).data?.adapters.records).toEqual({
      type: 'mongodb',
      database: 'bernard',
    })
  })

  it('refuses the mongodb records adapter without a database', () => {
    expect(withRecords({ type: 'mongodb' }).error?.issues.map((issue) => issue.path.join('.'))).toEqual([
      'adapters.records.database',
    ])
  })

  it('refuses a records branch on the mongodb adapter', () => {
    expect(
      withRecords({ type: 'mongodb', database: 'bernard', branch: 'main' }).error?.issues.map((issue) =>
        issue.path.join('.'),
      ),
    ).toEqual(['adapters.records'])
  })

  it('does not check a records branch for the mongodb adapter, whose database may be named like a base branch', () => {
    expect(withRecords({ type: 'mongodb', database: 'main' }).success).toBe(true)
  })

  it('refuses a records adapter it has none of', () => {
    expect(withRecords({ type: 'database' }).error?.issues.map((issue) => issue.path.join('.'))).toEqual([
      'adapters.records.type',
    ])
  })

  const withTelemetry = (telemetry: unknown) =>
    ConfigSchema.safeParse({
      harness: 'pi',
      project: { name: 'Acme' },
      adapters: { forge: { type: 'github' }, telemetry },
    })

  it('gives the runs branch its default when the telemetry names none', () => {
    expect(withTelemetry({ type: 'branch' }).data?.adapters.telemetry).toEqual({
      type: 'branch',
      branch: DEFAULT_RUNS_BRANCH,
    })
  })

  it('keeps the folder and the branch a branch telemetry names', () => {
    expect(withTelemetry({ type: 'branch', branch: 'data/runs', dir: 'tmp/runs' }).data?.adapters.telemetry).toEqual({
      type: 'branch',
      branch: 'data/runs',
      dir: 'tmp/runs',
    })
  })

  it.each(['main', 'feat/runs', 'ticket', 'runs..old', 'bernard/records'])(
    'refuses %s as the runs branch',
    (branch) => {
      const parsed = withTelemetry({ type: 'branch', branch })
      expect(parsed.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['adapters.telemetry.branch'])
    },
  )

  it('refuses a runs branch that git cannot hold beside the records branch', () => {
    const parsed = ConfigSchema.safeParse({
      harness: 'pi',
      project: { name: 'Acme' },
      adapters: {
        forge: { type: 'github' },
        records: { type: 'branch', branch: 'data/records' },
        telemetry: { type: 'branch', branch: 'data/records/runs' },
      },
    })
    expect(parsed.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['adapters.telemetry.branch'])
  })

  it('refuses the records branch a project names as the runs branch', () => {
    const parsed = ConfigSchema.safeParse({
      harness: 'pi',
      project: { name: 'Acme' },
      adapters: {
        forge: { type: 'github' },
        records: { type: 'branch', branch: 'data/records' },
        telemetry: { type: 'branch', branch: 'data/records' },
      },
    })
    expect(parsed.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['adapters.telemetry.branch'])
  })

  it('fills a config with the defaults of the core pipeline', () => {
    expect(
      recorded(
        ConfigSchema.parse({ harness: 'pi', project: { name: 'Acme' }, adapters: { forge: { type: 'github' } } }),
      ),
    ).toEqual({
      harness: 'pi',
      teamHarness: 'pi',
      maintenance: { app: [expect.any(String)], tests: expect.any(Array), exclude: [] },
      project: { name: 'Acme', language: 'English' },
      paths: { features: 'docs/features', scratch: 'tmp/factory' },
      branches: { feature: 'feat/{feature}-{slug}', ticket: 'ticket/{feature}-{ticket}' },
      models: {},
      claudeCode: { trusted: [] },
      adapters: {
        forge: { type: 'github', waitForPushChecks: true },
        records: { type: 'branch', branch: 'bernard/records' },
        telemetry: { type: 'jsonl' },
      },
      handoffs: {},
      segments: {
        ...recorded(DEFAULT_SEGMENTS),
        optimise: {
          start: 'digest',
          exits: ['done'],
          steps: {
            digest: { command: 'bernard optimise digest', onPass: 'optimise', onExhausted: 'BLOCK' },
            optimise: coreStep({ onPass: 'done', onExhausted: 'BLOCK' }),
          },
        },
      },
      pipelines: {
        default: {
          feature: 'required',
          upstream: {
            start: 'tickets',
            maxFailures: 2,
            steps: {
              tickets: coreStep({ onPass: 'DELIVER', onExhausted: 'BLOCK' }),
            },
          },
          decisions: 'block',
          scopes: {},
          maxCrashes: 2,
          maxSilence: '15m',
          commandTimeout: '10m',
          baseBranch: 'main',
          delivery: {
            pullRequests: 'per-feature',
            graphs: {
              ticket: {
                start: 'implement',
                maxFailures: 2,
                steps: {
                  implement: coreStep({ onPass: 'validate', onExhausted: 'BLOCK' }),
                  validate: coreStep({ onPass: 'code-review', onFail: 'implement', onExhausted: 'BLOCK' }),
                  'code-review': coreStep({
                    subagents: CORE_REVIEWERS,
                    onPass: 'ready-for-review',
                    onFail: 'apply-review',
                    onExhausted: 'ready-for-review',
                  }),
                  'apply-review': coreStep({ onPass: 'code-review', onExhausted: 'BLOCK' }),
                  'ready-for-review': { segment: 'ready-for-review', exits: { ready: 'DONE' } },
                },
              },
            },
          },
          downstream: {
            start: 'sync',
            maxFailures: 2,
            steps: {
              sync: { segment: 'sync', exits: { synced: 'ready-for-review' } },
              'ready-for-review': { segment: 'ready-for-review', exits: { ready: 'DONE' } },
            },
          },
        },
        optimise: {
          feature: 'generated',
          baseBranch: 'main',
          upstream: {
            start: 'scope',
            maxFailures: 2,
            steps: {
              scope: { command: 'bernard optimise scope', onPass: 'tickets', onExhausted: 'BLOCK' },
              tickets: { command: 'bernard optimise tickets', onPass: 'DELIVER', onExhausted: 'BLOCK' },
            },
          },
          decisions: 'decide-and-log',
          scopes: {
            'optimise--optimise': {
              write: ['.factory/**', '.pi/**', 'docs/features/*/optimise.json'],
            },
          },
          maxCrashes: 2,
          maxSilence: '15m',
          commandTimeout: '10m',
          delivery: {
            pullRequests: 'per-feature',
            graphs: {
              optimise: {
                start: 'optimise',
                maxFailures: 2,
                steps: {
                  optimise: { segment: 'optimise', exits: { done: 'merge' } },
                  merge: { segment: 'merge', exits: { merged: 'DONE' } },
                },
              },
            },
          },
          downstream: {
            start: 'sync',
            maxFailures: 2,
            steps: {
              sync: { segment: 'sync', exits: { synced: 'ready-for-review' } },
              'ready-for-review': { segment: 'ready-for-review', exits: { ready: 'DONE' } },
            },
          },
        },
        maintenance: {
          feature: 'generated',
          baseBranch: 'main',
          upstream: {
            start: 'scope',
            maxFailures: 2,
            steps: {
              scope: { command: 'bernard maintenance scope', onPass: 'app-hygiene', onExhausted: 'BLOCK' },
              'app-hygiene': coreStep({ handoff: 'hygiene', onPass: 'test-hygiene', onExhausted: 'BLOCK' }),
              'test-hygiene': coreStep({ handoff: 'hygiene', onPass: 'tickets', onExhausted: 'BLOCK' }),
              tickets: coreStep({ onPass: 'DELIVER', onExhausted: 'BLOCK' }),
            },
          },
          decisions: 'decide-and-log',
          scopes: {
            'app-hygiene': { write: ['docs/features/*/tickets/**'] },
            'test-hygiene': { write: ['docs/features/*/tickets/**'] },
            tickets: { write: ['docs/features/*/tickets/**'] },
            'upgrade-dependencies': { write: ['!(.factory|.pi)', '!(.factory|.pi)/**'] },
            'address-comments': { write: ['!(.factory|.pi)', '!(.factory|.pi)/**'] },
            'improve-app': { write: ['!(.factory|.pi)', '!(.factory|.pi)/**'] },
            'improve-tests': { write: ['!(.factory|.pi)', '!(.factory|.pi)/**'] },
            'apply-review': { write: ['!(.factory|.pi)', '!(.factory|.pi)/**'] },
          },
          maxCrashes: 2,
          maxSilence: '15m',
          commandTimeout: '10m',
          delivery: {
            pullRequests: 'per-ticket',
            graphs: {
              vulnerabilities: maintenanceGraph('upgrade-dependencies'),
              'review-comments': maintenanceGraph('address-comments'),
              'app-hygiene': maintenanceGraph('improve-app'),
              'test-hygiene': maintenanceGraph('improve-tests'),
            },
          },
          downstream: {
            start: 'report',
            maxFailures: 2,
            steps: { report: coreStep({ onPass: 'DONE', onExhausted: 'BLOCK' }) },
          },
        },
      },
      defaultPipeline: 'default',
      slots: {},
      ownSlots: {},
      skills: {},
    })
  })

  it('types the config and the pipelines a project writes as the schema parses them', () => {
    type Input = z.input<typeof ConfigSchema>
    type Prompted = 'slots' | 'ownSlots' | 'skills'
    expectTypeOf<Omit<FactoryConfigInput, Prompted>>().toEqualTypeOf<
      Omit<Input, 'pipelines' | 'segments' | 'handoffs' | Prompted>
    >()
    expectTypeOf<FactoryConfigInput['slots']>().toEqualTypeOf<Input['slots']>()
    expectTypeOf<FactoryConfigInput<SlotDeclaration>['ownSlots']>().toEqualTypeOf<Input['ownSlots']>()
    expectTypeOf<FactoryConfigInput['skills']>().toEqualTypeOf<Input['skills']>()
    expectTypeOf<PipelinesInput['pipelines'] | undefined>().toEqualTypeOf<Input['pipelines']>()
    expectTypeOf<Omit<PipelinesInput, 'pipelines'>>().toEqualTypeOf<Pick<Input, 'segments' | 'handoffs'>>()
  })

  it('takes a Jira tracker, its statuses keyed on the tracker events, and refuses an unknown event', () => {
    const config = (statuses: Record<string, string>) =>
      ConfigSchema.safeParse({
        harness: 'pi',
        project: { name: 'Acme' },
        adapters: { forge: { type: 'github' }, tracker: { type: 'jira', statuses } },
      })
    expect(config({ started: 'In Progress', done: 'Done' }).data?.adapters.tracker).toEqual({
      type: 'jira',
      statuses: { started: 'In Progress', done: 'Done' },
    })
    expect(config({ merged: 'Done' }).success).toBe(false)
  })

  it('takes the tracker create setting, defaults its link type, and refuses a missing issue type or an unknown key', () => {
    const config = (create: Record<string, string>) =>
      ConfigSchema.safeParse({
        harness: 'pi',
        project: { name: 'Acme' },
        adapters: { forge: { type: 'github' }, tracker: { type: 'jira', statuses: {}, create } },
      })
    expect(config({ issueType: 'Task' }).data?.adapters.tracker).toMatchObject({
      create: { issueType: 'Task', linkType: 'Blocks' },
    })
    expect(config({ issueType: 'Task', linkType: 'Relates' }).data?.adapters.tracker).toMatchObject({
      create: { issueType: 'Task', linkType: 'Relates' },
    })
    expect(config({ linkType: 'Blocks' }).success).toBe(false)
    expect(config({ issueType: 'Task', parent: 'EXP-1' }).success).toBe(false)
  })

  describe('a GitHub tracker', () => {
    const config = (tracker: Record<string, unknown>) =>
      ConfigSchema.safeParse({
        harness: 'pi',
        project: { name: 'Acme' },
        adapters: { forge: { type: 'github' }, tracker: { type: 'github', ...tracker } },
      })
    const fields = { Status: 'Dev team', 'Team progress': 'In progress' }

    it('takes statuses of several fields per event, and a create setting with an issue type', () => {
      expect(config({ statuses: { started: fields, done: { Status: 'Done' } } }).data?.adapters.tracker).toEqual({
        type: 'github',
        statuses: { started: fields, done: { Status: 'Done' } },
      })
      expect(config({ statuses: {}, create: { issueType: 'Task' } }).data?.adapters.tracker).toMatchObject({
        create: { issueType: 'Task' },
      })
    })

    it('refuses a status that is not an object', () => {
      expect(config({ statuses: { started: 'In progress' } }).success).toBe(false)
    })

    it('refuses an event with no field', () => {
      expect(config({ statuses: { started: {} } }).success).toBe(false)
    })

    it('refuses an unknown event', () => {
      expect(config({ statuses: { merged: fields } }).success).toBe(false)
    })

    it('refuses a link type in create, and a create with no issue type', () => {
      expect(config({ statuses: {}, create: { issueType: 'Task', linkType: 'Blocks' } }).success).toBe(false)
      expect(config({ statuses: {}, create: {} }).success).toBe(false)
    })
  })

  describe('an Asana tracker', () => {
    const config = (tracker: Record<string, unknown>) =>
      ConfigSchema.safeParse({
        harness: 'pi',
        project: { name: 'Acme' },
        adapters: { forge: { type: 'github' }, tracker: { type: 'asana', ...tracker } },
      })

    it('takes a section, fields and a completion per event, and a create setting with tags and an assignee', () => {
      const statuses = {
        started: { section: 'In progress', fields: { Stage: 'Dev', Team: 'Core' }, completed: false },
        inReview: { section: 'Review' },
        blocked: { fields: { Stage: 'Waiting for PO' } },
        done: { completed: true },
      }
      const create = { tags: ['1200000000000101'], assignee: 'dev@acme.test' }
      expect(config({ statuses, create }).data?.adapters.tracker).toEqual({ type: 'asana', statuses, create })
    })

    it('takes a create setting with neither tags nor an assignee', () => {
      expect(config({ statuses: {}, create: {} }).data?.adapters.tracker).toEqual({
        type: 'asana',
        statuses: {},
        create: {},
      })
    })

    it('refuses an event that sets nothing', () => {
      expect(config({ statuses: { started: {} } }).success).toBe(false)
    })

    it('refuses an event whose fields are empty', () => {
      expect(config({ statuses: { started: { section: 'In progress', fields: {} } } }).success).toBe(false)
    })

    it('refuses an unknown key in an event', () => {
      expect(config({ statuses: { started: { section: 'In progress', status: 'Doing' } } }).success).toBe(false)
    })

    it('refuses an unknown event', () => {
      expect(config({ statuses: { merged: { section: 'Done' } } }).success).toBe(false)
    })

    it('refuses an issue type or a link type in create', () => {
      expect(config({ statuses: {}, create: { issueType: 'Task' } }).success).toBe(false)
      expect(config({ statuses: {}, create: { linkType: 'Blocks' } }).success).toBe(false)
    })

    it('refuses empty tags and an empty assignee in create', () => {
      expect(config({ statuses: {}, create: { tags: [] } }).success).toBe(false)
      expect(config({ statuses: {}, create: { tags: [''] } }).success).toBe(false)
      expect(config({ statuses: {}, create: { assignee: '' } }).success).toBe(false)
    })

    it('refuses an unknown key on the tracker', () => {
      expect(config({ statuses: {}, project: '1200000000000001' }).success).toBe(false)
    })
  })

  describe('named pipelines', () => {
    const base = { harness: 'pi', project: { name: 'Acme' }, adapters: { forge: { type: 'github' } } }
    const parse = (extra: Record<string, unknown>) => ConfigSchema.safeParse({ ...base, ...extra })
    const messages = (extra: Record<string, unknown>) =>
      parse(extra).error?.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`) ?? []

    it('gives a config that declares none the default pipeline, chosen by default, and the optimise pipeline of the core', () => {
      const parsed = parse({})
      expect(Object.keys(parsed.data?.pipelines ?? {})).toEqual(['default', 'optimise', 'maintenance'])
      expect(parsed.data?.defaultPipeline).toBe('default')
    })

    it('keeps the pipelines it declares, with no default unless it names one', () => {
      const parsed = parse({
        pipelines: {
          feature: {},
          bugfix: { upstream: { start: 'tickets', steps: { tickets: agentStep({ onPass: 'DELIVER' }) } } },
        },
      })
      expect(Object.keys(parsed.data?.pipelines ?? {})).toEqual(['feature', 'bugfix', 'optimise', 'maintenance'])
      expect(parsed.data?.defaultPipeline).toBeUndefined()
      expect(parse({ pipelines: { feature: {} }, defaultPipeline: 'feature' }).data?.defaultPipeline).toBe('feature')
    })

    it('accepts a tickets script declared upstream', () => {
      const upstream = { start: 'tickets', steps: { tickets: { script: 'gen-tickets', onPass: 'DELIVER' } } }
      expect(
        parse({ pipelines: { feature: { upstream } } }).data?.pipelines.feature?.upstream.steps.tickets,
      ).toMatchObject({ script: 'gen-tickets', onPass: 'DELIVER' })
    })

    it('refuses a tickets step that sets both of command and script', () => {
      const upstream = { start: 'tickets', steps: { tickets: { command: 'x', script: 'y', onPass: 'DELIVER' } } }
      expect(
        parse({ pipelines: { feature: { upstream } } }).error?.issues.map((issue) => issue.path.join('.')),
      ).toEqual(['pipelines.feature.upstream.steps.tickets'])
    })

    it('gives each pipeline a base branch, main by default', () => {
      const parsed = parse({
        pipelines: { feature: {}, bugfix: { baseBranch: 'develop' }, hotfix: { baseBranch: 'develop' } },
      })
      const declared = ['feature', 'bugfix', 'hotfix']
      expect(declared.map((name) => parsed.data?.pipelines[name]?.baseBranch)).toEqual(['main', 'develop', 'develop'])
    })

    it('lists the distinct base branches of the pipelines, in declaration order', () => {
      const parsed = parse({
        pipelines: { feature: {}, bugfix: { baseBranch: 'develop' }, hotfix: { baseBranch: 'develop' } },
      })
      expect(parsed.data && baseBranchesOf(parsed.data)).toEqual(['main', 'develop'])
    })

    it('rejects an empty base branch, naming its pipeline', () => {
      expect(messages({ pipelines: { feature: { baseBranch: '' } } })).toEqual([
        expect.stringContaining('pipelines.feature.baseBranch'),
      ])
    })

    it('rejects the base a runner used to hold, whichever the runner', () => {
      const runner = (settings: Record<string, unknown>) => ({
        adapters: { forge: { type: 'github' }, runner: settings },
      })
      expect(messages(runner({ type: 'local', base: 'main' }))).toEqual([
        expect.stringContaining('Unrecognized key: "base"'),
      ])
      expect(messages(runner({ type: 'coder', template: 't', repo: 'r', base: 'main' }))).toEqual([
        expect.stringContaining('Unrecognized key: "base"'),
      ])
    })

    it('rejects a default that names no declared pipeline', () => {
      expect(messages({ pipelines: { feature: {} }, defaultPipeline: 'bugfix' })).toEqual([
        'defaultPipeline: "bugfix" is not a declared pipeline: the declared pipelines are "feature"',
      ])
      expect(messages({ defaultPipeline: 'feature' })).toEqual([
        'defaultPipeline: "feature" is not a declared pipeline: the declared pipelines are "default"',
      ])
    })

    it('rejects the old pipeline key, an empty list and a name that is not kebab-case', () => {
      expect(parse({ pipeline: {} }).success).toBe(false)
      expect(messages({ pipelines: {} })).toEqual(['pipelines: declare at least one pipeline'])
      expect(parse({ pipelines: { Feature: {} } }).success).toBe(false)
    })
  })
})

describe('the prompts a project adapts', () => {
  const base = { harness: 'pi', project: { name: 'Acme' }, adapters: { forge: { type: 'github' } } }
  const parse = (extra: Record<string, unknown>) => ConfigSchema.safeParse({ ...base, ...extra })
  const messages = (extra: Record<string, unknown>) =>
    parse(extra).error?.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`) ?? []
  const triage = definePrompt(z.strictObject({ label: z.string() }), ({ label }) => `Triage ${label}.`)
  const reviewer = (model?: 'fast' | 'deep') =>
    defineAgent({
      name: 'review-docs',
      description: 'Reviews the docs.',
      prompt: 'Review.',
      ...(model && { model }),
    })

  it('keeps the slots, the own slots and the skills a project sets', () => {
    const ownSlots = defineSlots({ release: { notes: required() } })
    const skill = { description: 'Triages issues.', prompt: triage({ label: 'bug' }), subagents: [reviewer()] }
    const parsed = parse({
      ownSlots,
      slots: { checks: { command: 'pnpm check' }, release: { notes: 'CHANGELOG.md' } },
      skills: { triage: skill, hello: { description: 'Says hello.', prompt: 'Say hello.' } },
    })
    expect(parsed.data?.ownSlots).toBe(ownSlots)
    expect(parsed.data?.slots).toEqual({ checks: { command: 'pnpm check' }, release: { notes: 'CHANGELOG.md' } })
    expect(parsed.data?.skills).toEqual({ triage: skill, hello: { description: 'Says hello.', prompt: 'Say hello.' } })
  })

  it('refuses a required slot left unfilled and a key no slot has, naming the slot', () => {
    expect(
      messages({ ownSlots: defineSlots({ release: { notes: required() } }), slots: { checks: { comand: 'make' } } }),
    ).toEqual(['slots: checks.comand: no such slot', 'slots: release.notes: required, and not filled'])
  })

  it('refuses an own slot named as a core slot', () => {
    expect(messages({ ownSlots: defineSlots({ checks: 'make check' }) })).toEqual([
      'ownSlots.checks: "checks" is a core slot: fill it under "slots", or give the project\'s own slot another name',
    ])
  })

  it('refuses own slots that are not a declaration', () => {
    expect(messages({ ownSlots: { release: 42 } })).toEqual([
      'ownSlots: slots declared with defineSlots: text, a function returning text, or required()',
    ])
  })

  it('refuses a skill name that is not kebab-case', () => {
    expect(parse({ skills: { Triage: { description: 'Triages.', prompt: 'Triage.' } } }).success).toBe(false)
  })

  it('refuses a skill prompt that is no prompt, and a subagent defineAgent did not build', () => {
    const skill = { description: 'Triages.', prompt: { text: 'Triage.' }, subagents: [{ name: 'review-docs' }] }
    expect(messages({ skills: { triage: skill } })).toEqual([
      'skills.triage.prompt: a prompt, built with definePrompt, or text',
      'skills.triage.subagents.0: a subagent, built with defineAgent',
    ])
  })

  it('refuses a skill subagent on a tier the harness maps to no model', () => {
    const skills = { triage: { description: 'Triages.', prompt: 'Triage.', subagents: [reviewer('deep')] } }
    expect(messages({ skills })).toEqual(['skills.triage.subagents.0.model: "deep" has no model in models.pi'])
    expect(messages({ skills, models: { pi: { deep: 'anthropic/claude-opus' } } })).toEqual([])
    expect(messages({ skills, harness: 'claude-code' })).toEqual([])
  })

  it('refuses an agent step whose prompt is the record of a past run, or whose subagent is only named', () => {
    const graph = (step: object) => ({
      pipelines: { main: { delivery: { graphs: { ticket: { start: 'report', steps: { report: step } } } } } },
    })
    const path = 'pipelines.main.delivery.graphs.ticket.steps.report'
    expect(messages(graph({ prompt: { params: {} }, subagents: ['review-docs'], onPass: 'DONE' }))).toEqual([
      `${path}.prompt: a prompt, built with definePrompt, or text`,
      `${path}.subagents.0: a subagent, built with defineAgent`,
    ])
    expect(messages(graph(agent(triage({ label: 'bug' }), { subagents: [reviewer()], onPass: 'DONE' })))).toEqual([])
  })

  const upstreamWith = (plan: object) => ({
    pipelines: {
      main: {
        upstream: { start: 'plan', steps: { plan, tickets: agentStep({ onPass: 'DELIVER' }) } },
      },
    },
  })
  const Plan = 'pipelines.main.upstream.steps.plan'

  it('takes an interactive step with its prompt, its description and its subagents', () => {
    const step = interactive(triage({ label: 'bug' }), {
      description: 'Triages the bugs with the developer.',
      subagents: [reviewer()],
      argumentHint: '<label>',
      onPass: 'tickets',
    })
    expect(messages(upstreamWith(step))).toEqual([])
    expect(parse(upstreamWith(step)).data?.pipelines.main?.upstream.steps.plan).toMatchObject(step)
  })

  it('refuses an interactive step whose subagent runs on a tier the harness maps to no model', () => {
    const step = interactive('Plan.', { description: 'Plans.', subagents: [reviewer('deep')], onPass: 'tickets' })
    expect(messages(upstreamWith(step))).toEqual([`${Plan}.subagents.0.model: "deep" has no model in models.pi`])
  })

  it('tells a prompt nobody called from what is no prompt, at the step', () => {
    const uncalled = 'this prompt is a function: call it, as in implement(), with its params when it takes some'
    expect(messages(upstreamWith({ prompt: triage, onPass: 'tickets' }))).toEqual([`${Plan}.prompt: ${uncalled}`])
    expect(
      messages(upstreamWith({ interactive: true, prompt: triage, description: 'Plans.', onPass: 'tickets' })),
    ).toEqual([`${Plan}.prompt: ${uncalled}`])
  })

  it('fills the core slots, and the own slots whose declaration it is given', () => {
    const ownSlots = defineSlots({ release: { notes: required() } })
    const slots = fillSlots({ checks: { command: 'make' }, release: { notes: 'CHANGELOG.md' } }, ownSlots)
    expect(messages({ ownSlots, slots })).toEqual([])
    expect(messages({ slots: fillSlots({ checks: { command: 'make' } }) })).toEqual([])
    // @ts-expect-error no slot is named so
    fillSlots({ checks: { comand: 'make' } })
    // @ts-expect-error the project's own required slot is left unfilled
    fillSlots({ checks: { command: 'make' } }, ownSlots)
  })

  it('types the slots against the core slots and the project own', () => {
    const ownSlots = defineSlots({ release: { notes: required() } })
    const forge = { type: 'github' } as const
    defineConfig({
      harness: 'pi',
      project: { name: 'Acme' },
      adapters: { forge },
      ownSlots,
      slots: { release: { notes: 'CHANGELOG.md' } },
    })
    // @ts-expect-error the project's own required slot is left unfilled
    defineConfig({ harness: 'pi', project: { name: 'Acme' }, adapters: { forge }, ownSlots, slots: {} })
    // @ts-expect-error no slot is named so
    defineConfig({ harness: 'pi', project: { name: 'Acme' }, adapters: { forge }, slots: { chekcs: 'make' } })
  })
})
