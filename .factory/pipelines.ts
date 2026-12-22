import { definePipelines, z } from '@theodo/bernard/config'

const Need = z.enum(['docker', 'coder', 'claude-token', 'copilot-token', 'chromium'])

const docs = [
  'docs/assets/**',
  'docs/features/**',
  'docs/glossary/**',
  'docs/idr/**',
  'docs/overlay/**',
  'docs/recipes/**',
  'docs/*.md',
]

const sources = [
  'packages/**',
  'package.json',
  'pnpm-lock.yaml',
  'core/**',
  'demo/**',
  ...docs,
  'fixtures/**',
  'scripts/**',
  '.factory/**',
  '.claude/**',
  'README.md',
  'CONTEXT.md',
  'CONTRIBUTING.md',
]

export default definePipelines({
  pipelines: {
    feature: {
      upstream: {
        start: 'plan',
        steps: {
          plan: { onPass: 'proposed-adrs' },
          'proposed-adrs': {
            script: 'proposed-adrs.sh',
            onPass: 'tickets',
            onFail: { 'adr-proposed': 'adr-review' },
            maxFailures: 10,
          },
          'adr-review': { gate: true, onPass: 'adr-sync', onChanges: 'plan' },
          'adr-sync': { segment: 'sync', exits: { synced: 'accept-adrs' } },
          'accept-adrs': { script: 'accept-adrs.sh', onPass: 'tickets' },
          tickets: { onPass: 'DELIVER' },
        },
      },
      openQuestions: 'decide-and-log',
      downstream: {
        start: 'sync',
        steps: {
          sync: { segment: 'sync', exits: { synced: 'int-tests' } },
          'int-tests': {
            script: 'int-tests.sh',
            onPass: 'ready-for-review',
            onFail: { 'ci-red': 'ci-fix' },
            timeout: '30m',
          },
          'ci-fix': { onPass: 'int-tests' },
          'ready-for-review': { segment: 'ready-for-review', exits: { ready: 'DONE' } },
        },
      },
      scopes: {
        implement: { write: sources },
        'apply-review': { write: sources },
        validate: { write: ['tmp/**', 'packages/docs/.vitepress/.temp/**'] },
        'code-review': { write: ['tmp/**', 'packages/docs/.vitepress/.temp/**'] },
        write: {
          write: [
            ...docs,
            'demo/README.md',
            'demo/scripts/**',
            'README.md',
            'CONTEXT.md',
            'CONTRIBUTING.md',
            'CLAUDE.md',
            'packages/*/README.md',
            'packages/docs/**',
          ],
        },
        verify: { write: ['tmp/**', 'packages/docs/.vitepress/.temp/**'] },
        config: {
          write: [
            'biome.json',
            'knip.json',
            'package.json',
            'pnpm-lock.yaml',
            'pnpm-workspace.yaml',
            'tsconfig.json',
            'vitest.config.ts',
            'tsdown.config.ts',
            'packages/*/package.json',
            'packages/*/tsconfig*.json',
            '.github/workflows/**',
            'CLAUDE.md',
            ...docs,
          ],
        },
      },
      delivery: {
        graphs: {
          ticket: {
            description: 'A change to source or tests, with the docs and demo that go with it.',
            steps: {
              implement: { onPass: 'validate', model: 'deep' },
              validate: { onPass: 'code-review', onFail: 'implement' },
              'code-review': {
                onPass: 'merge',
                onFail: 'apply-review',
                onExhausted: 'merge',
                model: 'deep',
              },
              'apply-review': { onPass: 'code-review' },
              merge: { segment: 'merge', exits: { merged: 'DONE' } },
            },
          },
          'config-evolution': {
            description:
              'A change only to the tooling config, the files its `config` step may write, `CLAUDE.md` and `docs/` but for `docs/adr/` included: no source and no test, and no dependency its own diff leaves unused. Anything else goes through `ticket`.',
            start: 'config',
            steps: {
              config: { onPass: 'validate' },
              validate: { onPass: 'code-review', onFail: 'config' },
              'code-review': { onPass: 'merge', onFail: 'config', onExhausted: 'merge', model: 'deep' },
              merge: { segment: 'merge', exits: { merged: 'DONE' } },
            },
          },
          'docs-demo': {
            description:
              'A change only to documentation or the demo: the files its `write` step may write (`docs/` but for `docs/adr/`, `demo/README.md`, `demo/scripts/**`, the root Markdown files, package READMEs, `packages/docs/**`), with no other source and no test. A ticket that also changes other source goes through `ticket`.',
            start: 'write',
            steps: {
              write: { onPass: 'review', model: 'deep' },
              review: { parallel: ['verify', 'proofread'], onPass: 'merge', onFail: 'write' },
              verify: { script: 'verify', timeout: '30m' },
              proofread: { model: 'deep' },
              merge: { segment: 'merge', exits: { merged: 'DONE' } },
            },
          },
        },
      },
    },
  },
  handoffs: {
    write: {
      demos: z
        .array(
          z.strictObject({
            command: z.string().min(1).describe('The shell command that runs the demo, from the repository root.'),
            proves: z
              .string()
              .min(1)
              .describe('The claim the demo proves: it fails by itself when the claim is false.'),
            needs: z.array(Need).describe('What the demo cannot run without. A demo whose need is missing is not run.'),
          }),
        )
        .describe('The demos the ticket adds or changes, for the `verify` lane to run. Empty for a docs-only ticket.'),
      verdicts: z
        .array(
          z.discriminatedUnion('verdict', [
            z.strictObject({ from: z.string().min(1), finding: z.int().min(0), verdict: z.literal('fixed') }),
            z.strictObject({
              from: z.string().min(1),
              finding: z.int().min(0),
              verdict: z.literal('contested'),
              proof: z.string().min(1),
            }),
          ]),
        )
        .describe(
          "One verdict per finding of each failed lane: `from` is the failure's `handoffDir`, and `finding` the finding's position in its handoff's `findings` (proofread) or `results` (verify). Empty on the first attempt.",
        ),
    },
    proofread: {
      findings: z
        .array(
          z.strictObject({
            file: z.string().min(1),
            line: z.int().min(1).optional(),
            severity: z.enum(['blocking', 'major', 'minor']),
            summary: z.string().min(1).describe('The defect, in one sentence.'),
            evidence: z.string().min(1).describe('The code, doc or demo line that shows it.'),
          }),
        )
        .describe('What is wrong with the docs and demos of the ticket. Empty when nothing is.'),
    },
    config: {
      findingsFrom: z
        .string()
        .min(1)
        .nullable()
        .describe('The validation or code review handoff the verdicts answer, or null when none sent the ticket back.'),
      verdicts: z
        .array(
          z.discriminatedUnion('verdict', [
            z.strictObject({ finding: z.int().min(0), verdict: z.literal('fixed') }),
            z.strictObject({ finding: z.int().min(0), verdict: z.literal('contested'), proof: z.string().min(1) }),
          ]),
        )
        .describe(
          "One verdict per finding of `findingsFrom`, `finding` being the finding's position in its `findings`.",
        ),
    },
  },
})
