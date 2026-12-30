import { agent, definePipelines, SYNC_SEGMENT } from '@theodo/bernard/config'
import { applyReview, ciFix, codeReview, coreReviewers, implement, tickets, validate } from '@theodo/bernard/prompts'
import { handoffs } from './handoffs.ts'
import { config } from './prompts/config.ts'
import { plan } from './prompts/plan.ts'
import { proofread } from './prompts/proofread.ts'
import { uiReview } from './prompts/ui-review.ts'
import { write } from './prompts/write.ts'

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
          plan: agent(plan(), { onPass: 'adr' }),
          adr: { segment: 'adr', exits: { accepted: 'tickets', 'changes-requested': 'plan' } },
          tickets: agent(tickets(), { onPass: 'DELIVER' }),
        },
      },
      decisions: 'decide-and-log',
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
          'ci-fix': agent(ciFix(), { onPass: 'int-tests' }),
          'ready-for-review': { segment: 'ready-for-review', exits: { ready: 'DONE' } },
        },
      },
      scopes: {
        implement: { write: sources },
        'apply-review': { write: sources },
        validate: { write: ['tmp/**', 'packages/docs/.vitepress/.temp/**'] },
        'code-review': { write: ['tmp/factory/**', 'packages/docs/.vitepress/.temp/**'] },
        'ui-review': { write: ['tmp/ui-review/**'] },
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
            description:
              'A change to source or tests that does not change what the viewer shows, with the docs and demo that go with it.',
            steps: {
              implement: agent(implement(), { onPass: 'validate', model: 'deep' }),
              validate: agent(validate(), { onPass: 'code-review', onFail: 'implement' }),
              'code-review': agent(codeReview(), {
                onPass: 'merge',
                onFail: 'apply-review',
                onExhausted: 'merge',
                maxFailures: 4,
                model: 'deep',
                subagents: coreReviewers,
              }),
              'apply-review': agent(applyReview(), { onPass: 'code-review' }),
              merge: { segment: 'merge', exits: { merged: 'DONE' } },
            },
          },
          'config-evolution': {
            description:
              'A change only to the tooling config, the files its `config` step may write, `CLAUDE.md` and `docs/` but for `docs/adr/` included: no source and no test, and no dependency its own diff leaves unused. Anything else goes through `ticket`.',
            start: 'config',
            steps: {
              config: agent(config, { onPass: 'validate' }),
              validate: agent(validate(), { onPass: 'code-review', onFail: 'config' }),
              'code-review': agent(codeReview(), {
                onPass: 'merge',
                onFail: 'config',
                onExhausted: 'merge',
                maxFailures: 4,
                model: 'deep',
                subagents: coreReviewers,
              }),
              merge: { segment: 'merge', exits: { merged: 'DONE' } },
            },
          },
          viewer: {
            description:
              "A change to what the viewer shows: `packages/viewer/**` pages, components and styles whose result a person sees. Its review opens the changed pages and judges their screenshots, and its pull request description shows them. A change that touches only the viewer's API, tests or types, with no visible effect, and everything else, goes through `ticket`.",
            steps: {
              implement: agent(implement(), { onPass: 'validate', model: 'deep' }),
              validate: agent(validate(), { onPass: 'review', onFail: 'implement' }),
              review: {
                parallel: ['code-review', 'ui-review'],
                onPass: 'screenshots',
                onFail: 'apply-review',
                onExhausted: 'merge',
                maxFailures: 4,
              },
              'code-review': agent(codeReview(), { model: 'deep', subagents: coreReviewers }),
              'ui-review': agent(uiReview(), { model: 'deep' }),
              'apply-review': agent(applyReview(), { onPass: 'review' }),
              screenshots: { script: 'screenshots', onPass: 'merge', timeout: '10m' },
              merge: { segment: 'merge', exits: { merged: 'DONE' } },
            },
          },
          'docs-demo': {
            description:
              'A change only to documentation or the demo: the files its `write` step may write (`docs/` but for `docs/adr/`, `demo/README.md`, `demo/scripts/**`, the root Markdown files, package READMEs, `packages/docs/**`), with no other source and no test. A ticket that also changes other source goes through `ticket`.',
            start: 'write',
            steps: {
              write: agent(write(), { onPass: 'review', model: 'deep' }),
              review: {
                parallel: ['verify', 'proofread'],
                onPass: 'merge',
                onFail: 'write',
                onExhausted: 'merge',
                maxFailures: 4,
              },
              verify: { script: 'verify', timeout: '30m' },
              proofread: agent(proofread(), { model: 'deep' }),
              merge: { segment: 'merge', exits: { merged: 'DONE' } },
            },
          },
        },
      },
    },
  },
  segments: {
    adr: {
      start: 'proposed',
      exits: ['accepted', 'changes-requested'],
      steps: {
        proposed: {
          script: 'proposed-adrs.sh',
          onPass: 'accepted',
          onFail: { 'adr-proposed': 'review' },
          maxFailures: 10,
        },
        review: { gate: true, onPass: 'pull', onChanges: 'changes-requested' },
        pull: { ...SYNC_SEGMENT.steps.pull, onPass: 'accept' },
        prepare: SYNC_SEGMENT.steps.prepare,
        accept: { script: 'accept-adrs.sh', onPass: 'accepted' },
      },
    },
  },
  handoffs,
})
