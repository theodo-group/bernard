import { coreReviewers } from '#contracts/core/agents/review.ts'
import { addressComments } from '#contracts/core/prompts/address-comments.ts'
import { applyReview } from '#contracts/core/prompts/apply-review.ts'
import { codeReview } from '#contracts/core/prompts/code-review.ts'
import { improveApp } from '#contracts/core/prompts/improve-app.ts'
import { improveTests } from '#contracts/core/prompts/improve-tests.ts'
import { maintenanceTickets } from '#contracts/core/prompts/maintenance-tickets.ts'
import { optimise } from '#contracts/core/prompts/optimise.ts'
import { report } from '#contracts/core/prompts/report.ts'
import { upgradeDependencies } from '#contracts/core/prompts/upgrade-dependencies.ts'
import { globsOutside } from '#contracts/globs/globs-outside.ts'
import type { Prompt } from '#contracts/prompt/prompt.ts'
import { agent } from '#contracts/step/step-input.ts'
import { withDefaultSegments } from './default-segments.ts'
import { MERGE, READY_FOR_REVIEW, REPORT } from './ending.ts'
import {
  DEFAULT_DOWNSTREAM,
  DEFAULT_PIPELINE_NAME,
  type PipelineDefinition,
  PipelineDefinitionSchema,
} from './pipeline.ts'
import { type Segments, SegmentsSchema } from './segment.ts'
import { CALL_SEPARATOR } from './segment-call.ts'

const OPTIMISE_STEP = 'optimise'

const OPTIMISE_CALL = 'optimise'

export const OPTIMISE_PIPELINE = 'optimise'

export const MAINTENANCE_PIPELINE = 'maintenance'

export const DRY_RUN_PIPELINE = 'dry-run'

export const HYGIENE_STEPS = { 'app-hygiene': 'improve-app', 'test-hygiene': 'improve-tests' } as const

export const NOTHING_TO_FIX = 'nothing-to-fix'

export const CORE_PIPELINE_NAMES: readonly string[] = [OPTIMISE_PIPELINE, MAINTENANCE_PIPELINE, DRY_RUN_PIPELINE]

export const CORE_SEGMENTS: Segments = SegmentsSchema.parse({
  optimise: {
    start: 'digest',
    exits: ['done'],
    steps: {
      digest: { command: 'bernard optimise digest', onPass: OPTIMISE_STEP },
      [OPTIMISE_STEP]: agent(optimise(), { onPass: 'done' }),
    },
  },
})

export const corePipelines = (
  featuresFolder: string,
  { baseBranch, renderedFolders, dryRun }: { baseBranch: string; renderedFolders: string[]; dryRun: string },
): Record<string, PipelineDefinition> => ({
  [OPTIMISE_PIPELINE]: PipelineDefinitionSchema.parse({
    feature: 'generated',
    baseBranch,
    upstream: {
      start: 'scope',
      steps: {
        scope: { command: 'bernard optimise scope', onPass: 'tickets' },
        tickets: { command: 'bernard optimise tickets', onPass: 'DELIVER' },
      },
    },
    decisions: 'decide-and-log',
    scopes: {
      [`${OPTIMISE_CALL}${CALL_SEPARATOR}${OPTIMISE_STEP}`]: {
        write: ['.factory/**', ...renderedFolders, `${featuresFolder}/*/optimise.json`],
      },
    },
    delivery: {
      pullRequests: 'per-feature',
      graphs: {
        optimise: {
          start: OPTIMISE_CALL,
          steps: {
            [OPTIMISE_CALL]: { segment: 'optimise', exits: { done: MERGE } },
            [MERGE]: {
              segment: MERGE,
              params: { optimise: true },
              exits: { merged: 'DONE' },
            },
          },
        },
      },
    },
    downstream: {
      ...DEFAULT_DOWNSTREAM,
      steps: {
        ...DEFAULT_DOWNSTREAM.steps,
        [READY_FOR_REVIEW]: {
          ...DEFAULT_DOWNSTREAM.steps[READY_FOR_REVIEW],
          params: { optimise: true },
        },
      },
    },
  }),
  [MAINTENANCE_PIPELINE]: maintenancePipeline(featuresFolder, { baseBranch, renderedFolders }),
  [DRY_RUN_PIPELINE]: PipelineDefinitionSchema.parse({
    feature: 'generated',
    baseBranch,
    upstream: {
      start: REPORT,
      steps: { [REPORT]: { command: dryRun, onPass: 'DONE', maxFailures: 0, timeout: '1h' } },
    },
  }),
})

const MAINTENANCE_GRAPHS: Record<string, { step: string; prompt: () => Prompt; description: string }> = {
  vulnerabilities: {
    step: 'upgrade-dependencies',
    prompt: upgradeDependencies,
    description: 'Upgrades the vulnerable dependencies. Depends on `counts.vulnerabilities`.',
  },
  'review-comments': {
    step: 'address-comments',
    prompt: addressComments,
    description: 'Applies the review comments left unresolved. Depends on `counts.reviewThreads`.',
  },
  'app-hygiene': {
    step: HYGIENE_STEPS['app-hygiene'],
    prompt: improveApp,
    description: 'Improves the app code changed lately. The `scope` step writes its tickets.',
  },
  'test-hygiene': {
    step: HYGIENE_STEPS['test-hygiene'],
    prompt: improveTests,
    description: 'Makes the tests changed lately clearer. The `scope` step writes its tickets.',
  },
}

const isHygiene = (graph: string) => Object.hasOwn(HYGIENE_STEPS, graph)

function maintenancePipeline(
  featuresFolder: string,
  { baseBranch, renderedFolders }: { baseBranch: string; renderedFolders: string[] },
): PipelineDefinition {
  const projectFiles = { write: globsOutside(['.factory/**', ...renderedFolders]) }
  return PipelineDefinitionSchema.parse({
    feature: 'generated',
    baseBranch,
    upstream: {
      start: 'scope',
      steps: {
        scope: { command: 'bernard maintenance scope', onPass: 'tickets' },
        tickets: agent(maintenanceTickets(), { onPass: 'DELIVER' }),
      },
    },
    decisions: 'decide-and-log',
    scopes: {
      tickets: { write: [`${featuresFolder}/*/tickets/**`] },
      ...Object.fromEntries(Object.values(MAINTENANCE_GRAPHS).map(({ step }) => [step, projectFiles])),
      'apply-review': projectFiles,
    },
    delivery: {
      pullRequests: 'per-ticket',
      graphs: Object.fromEntries(
        Object.entries(MAINTENANCE_GRAPHS).map(([name, { step, prompt, description }]) => [
          name,
          {
            description,
            start: step,
            steps: {
              [step]: agent(prompt(), {
                handoff: 'implement',
                onPass: 'code-review',
                ...(isHygiene(name) && { onFail: { [NOTHING_TO_FIX]: REPORT } }),
              }),
              'code-review': agent(codeReview(), {
                subagents: coreReviewers,
                onPass: READY_FOR_REVIEW,
                onFail: 'apply-review',
                onExhausted: READY_FOR_REVIEW,
              }),
              'apply-review': agent(applyReview(), { onPass: 'code-review' }),
              [READY_FOR_REVIEW]: { segment: READY_FOR_REVIEW, exits: { ready: isHygiene(name) ? REPORT : 'DONE' } },
              ...(isHygiene(name) && { [REPORT]: agent(report(), { onPass: 'DONE' }) }),
            },
          },
        ]),
      ),
    },
    downstream: { start: REPORT, steps: { [REPORT]: agent(report(), { onPass: 'DONE' }) } },
  })
}

export const withCoreSegments = (segments: Segments): Segments => ({
  ...withDefaultSegments(segments),
  ...CORE_SEGMENTS,
})

export const declaredPipelines = (
  pipelines: Record<string, PipelineDefinition> | undefined,
): Record<string, PipelineDefinition> => pipelines ?? { [DEFAULT_PIPELINE_NAME]: PipelineDefinitionSchema.parse({}) }
