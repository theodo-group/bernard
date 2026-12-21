import { withDefaultSegments } from './default-segments.ts'
import { MERGE, READY_FOR_REVIEW } from './ending.ts'
import { globsOutside } from './globs-outside.ts'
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
      [OPTIMISE_STEP]: { onPass: 'done' },
    },
  },
})

export const corePipelines = (
  featuresFolder: string,
  { baseBranch, renderedFolders }: { baseBranch: string; renderedFolders: string[] },
): Record<string, PipelineDefinition> => ({
  [OPTIMISE_PIPELINE]: PipelineDefinitionSchema.parse({
    baseBranch,
    upstream: {
      start: 'scope',
      steps: {
        scope: { command: 'bernard optimise scope', onPass: 'tickets' },
        tickets: { command: 'bernard optimise tickets', onPass: 'DELIVER' },
      },
    },
    openQuestions: 'decide-and-log',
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

const MAINTENANCE_GRAPHS: Record<string, { step: string; description: string }> = {
  vulnerabilities: {
    step: 'upgrade-dependencies',
    description: 'Upgrades the vulnerable dependencies. Depends on `counts.vulnerabilities`.',
  },
  'review-comments': {
    step: 'address-comments',
    description: 'Applies the review comments left unresolved. Depends on `counts.reviewThreads`.',
  },
  'app-hygiene': {
    step: 'improve-app',
    description: 'Improves the app code changed lately. Depends on `counts.appFiles`.',
  },
  'test-hygiene': {
    step: 'improve-tests',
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
    baseBranch,
    upstream: {
      start: 'scope',
      steps: {
        scope: { command: 'bernard maintenance scope', onPass: 'app-hygiene' },
        'app-hygiene': { handoff: 'hygiene', onPass: 'test-hygiene' },
        'test-hygiene': { handoff: 'hygiene', onPass: 'tickets' },
        tickets: { skill: 'maintenance-tickets', onPass: 'DELIVER' },
      },
    },
    openQuestions: 'decide-and-log',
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
        Object.entries(MAINTENANCE_GRAPHS).map(([name, { step, description }]) => [
          name,
          {
            description,
            start: step,
            steps: {
              [step]: { handoff: 'implement', onPass: 'code-review' },
              'code-review': { onPass: READY_FOR_REVIEW, onFail: 'apply-review', onExhausted: READY_FOR_REVIEW },
              'apply-review': { onPass: 'code-review' },
              [READY_FOR_REVIEW]: { segment: READY_FOR_REVIEW, exits: { ready: 'DONE' } },
            },
          },
        ]),
      ),
    },
    downstream: { start: 'report', steps: { report: { onPass: 'DONE' } } },
  })
}

export const withCoreSegments = (segments: Segments): Segments => ({
  ...withDefaultSegments(segments),
  ...CORE_SEGMENTS,
})

export const declaredPipelines = (
  pipelines: Record<string, PipelineDefinition> | undefined,
): Record<string, PipelineDefinition> => pipelines ?? { [DEFAULT_PIPELINE_NAME]: PipelineDefinitionSchema.parse({}) }
