import { coreReviewers } from './core/agents/review.ts'
import { addressComments } from './core/prompts/address-comments.ts'
import { appHygiene } from './core/prompts/app-hygiene.ts'
import { applyReview } from './core/prompts/apply-review.ts'
import { codeReview } from './core/prompts/code-review.ts'
import { improveApp } from './core/prompts/improve-app.ts'
import { improveTests } from './core/prompts/improve-tests.ts'
import { maintenanceTickets } from './core/prompts/maintenance-tickets.ts'
import { optimise } from './core/prompts/optimise.ts'
import { report } from './core/prompts/report.ts'
import { testHygiene } from './core/prompts/test-hygiene.ts'
import { upgradeDependencies } from './core/prompts/upgrade-dependencies.ts'
import { withDefaultSegments } from './default-segments.ts'
import { MERGE, READY_FOR_REVIEW } from './ending.ts'
import { globsOutside } from './globs-outside.ts'
import {
  DEFAULT_DOWNSTREAM,
  DEFAULT_PIPELINE_NAME,
  type PipelineDefinition,
  PipelineDefinitionSchema,
} from './pipeline.ts'
import type { Prompt } from './prompt/prompt.ts'
import { type Segments, SegmentsSchema } from './segment.ts'
import { CALL_SEPARATOR } from './segment-call.ts'
import { agent } from './step-input.ts'

const OPTIMISE_STEP = 'optimise'

const OPTIMISE_CALL = 'optimise'

const OPTIMISE_PIPELINE = 'optimise'

export const MAINTENANCE_PIPELINE = 'maintenance'

export const HYGIENE_STEPS = ['app-hygiene', 'test-hygiene'] as const

export const CORE_PIPELINE_NAMES: readonly string[] = [OPTIMISE_PIPELINE, MAINTENANCE_PIPELINE]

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
  { baseBranch, renderedFolders }: { baseBranch: string; renderedFolders: string[] },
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
            [MERGE]: { segment: MERGE, exits: { merged: 'DONE' } },
          },
        },
      },
    },
    downstream: DEFAULT_DOWNSTREAM,
  }),
  [MAINTENANCE_PIPELINE]: maintenancePipeline(featuresFolder, { baseBranch, renderedFolders }),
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
    step: 'improve-app',
    prompt: improveApp,
    description: 'Improves the app code changed lately. Depends on `counts.appFiles`.',
  },
  'test-hygiene': {
    step: 'improve-tests',
    prompt: improveTests,
    description: 'Makes the tests changed lately clearer. Depends on `counts.testFiles`.',
  },
}

function maintenancePipeline(
  featuresFolder: string,
  { baseBranch, renderedFolders }: { baseBranch: string; renderedFolders: string[] },
): PipelineDefinition {
  const ticketFiles = { write: [`${featuresFolder}/*/tickets/**`] }
  const projectFiles = { write: globsOutside(['.factory/**', ...renderedFolders]) }
  return PipelineDefinitionSchema.parse({
    feature: 'generated',
    baseBranch,
    upstream: {
      start: 'scope',
      steps: {
        scope: { command: 'bernard maintenance scope', onPass: 'app-hygiene' },
        'app-hygiene': agent(appHygiene(), { handoff: 'hygiene', onPass: 'test-hygiene' }),
        'test-hygiene': agent(testHygiene(), { handoff: 'hygiene', onPass: 'tickets' }),
        tickets: agent(maintenanceTickets(), { onPass: 'DELIVER' }),
      },
    },
    decisions: 'decide-and-log',
    scopes: {
      'app-hygiene': ticketFiles,
      'test-hygiene': ticketFiles,
      tickets: ticketFiles,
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
              [step]: agent(prompt(), { handoff: 'implement', onPass: 'code-review' }),
              'code-review': agent(codeReview(), {
                subagents: coreReviewers,
                onPass: READY_FOR_REVIEW,
                onFail: 'apply-review',
                onExhausted: READY_FOR_REVIEW,
              }),
              'apply-review': agent(applyReview(), { onPass: 'code-review' }),
              [READY_FOR_REVIEW]: { segment: READY_FOR_REVIEW, exits: { ready: 'DONE' } },
            },
          },
        ]),
      ),
    },
    downstream: { start: 'report', steps: { report: agent(report(), { onPass: 'DONE' }) } },
  })
}

export const withCoreSegments = (segments: Segments): Segments => ({
  ...withDefaultSegments(segments),
  ...CORE_SEGMENTS,
})

export const declaredPipelines = (
  pipelines: Record<string, PipelineDefinition> | undefined,
): Record<string, PipelineDefinition> => pipelines ?? { [DEFAULT_PIPELINE_NAME]: PipelineDefinitionSchema.parse({}) }
