import { agent, definePipelines, SYNC_SEGMENT, z } from '@theodo/bernard/config'
import { applyReview, ciFix, codeReview, coreReviewers, implement, tickets, validate } from '@theodo/bernard/prompts'
import { DeclaredShotsSchema } from '../packages/viewer/screenshots/shots.ts'
import { config } from './prompts/config.ts'
import { plan } from './prompts/plan.ts'
import { proofread } from './prompts/proofread.ts'
import { uiReview } from './prompts/ui-review.ts'
import { write } from './prompts/write.ts'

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
          plan: agent(plan(), { onPass: 'adr' }),
          adr: { segment: 'adr', exits: { accepted: 'tickets', 'changes-requested': 'plan' } },
          tickets: agent(tickets(), { onPass: 'DELIVER' }),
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
              review: { parallel: ['code-review', 'ui-review'], onPass: 'screenshots', onFail: 'apply-review' },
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
              review: { parallel: ['verify', 'proofread'], onPass: 'merge', onFail: 'write' },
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
  handoffs: {
    implement: {
      shots: DeclaredShotsSchema.describe(
        'The pages the ticket changed, one shot each, in the shape of packages/viewer/screenshots/shoot.ts. Empty when no page of the viewer changed.',
      ),
    },
    'ui-review': {
      shots: z.array(z.string().min(1)).describe('The names of the shots judged.'),
      screenshots: z
        .array(z.string().min(1))
        .describe('The paths of the PNGs judged, under `tmp/ui-review/`. Empty when the ticket changed no page.'),
      findings: z
        .array(
          z.strictObject({
            shot: z.string().min(1).describe("The shot's `name`, or the route of a changed page with no shot."),
            severity: z.enum(['blocking', 'major', 'minor', 'nit']),
            criterion: z.string().min(1).describe('The criterion of the `ui-review` prompt the shot breaks.'),
            summary: z.string().min(1).describe('The defect, in one sentence.'),
            evidence: z.string().min(1).describe('What the screenshot or the diff shows.'),
          }),
        )
        .describe('What is wrong with the pages of the ticket. Empty when nothing is.'),
    },
    'apply-review': {
      shots: DeclaredShotsSchema.optional().describe(
        'The shots of the viewer, when the fixes change the pages the ticket shoots: `ui-review` reads them in place of the `implement` shots. Leave out when they stay as they are.',
      ),
      uiFindingsFrom: z
        .string()
        .min(1)
        .nullable()
        .describe('The `ui-review` handoff the `uiVerdicts` answer, or null when no UI review sent the ticket back.'),
      uiVerdicts: z
        .array(
          z.discriminatedUnion('verdict', [
            z.strictObject({ finding: z.int().min(0), verdict: z.literal('fixed') }),
            z.strictObject({ finding: z.int().min(0), verdict: z.literal('contested'), proof: z.string().min(1) }),
          ]),
        )
        .describe(
          "One verdict per finding of `uiFindingsFrom`, `finding` being the finding's position in its `findings`.",
        ),
    },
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
