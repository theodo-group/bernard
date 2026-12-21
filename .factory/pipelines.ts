import { definePipelines, z } from '@theodo/bernard/config'

const sources = [
  'packages/**',
  'package.json',
  'pnpm-lock.yaml',
  'core/**',
  'demo/**',
  'docs/**',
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
      upstream: { start: 'plan', steps: { plan: { onPass: 'tickets' }, tickets: { onPass: 'DELIVER' } } },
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
            'docs/**',
          ],
        },
      },
      delivery: {
        graphs: {
          ticket: {
            description: 'A change to source, tests, docs or the demo.',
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
              'A change only to the tooling config, the files its `config` step may write: no source and no test, and no dependency its own diff leaves unused. Anything else goes through `ticket`.',
            start: 'config',
            steps: {
              config: { onPass: 'validate' },
              validate: { onPass: 'code-review', onFail: 'config' },
              'code-review': { onPass: 'merge', onFail: 'config', onExhausted: 'merge', model: 'deep' },
              merge: { segment: 'merge', exits: { merged: 'DONE' } },
            },
          },
        },
      },
    },
  },
  handoffs: {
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
