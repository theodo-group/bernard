import { FeatureName } from '@bernard/contracts/ids'
import { type Pipeline, PipelineSchema } from '@bernard/contracts/pipeline/pipeline'
import { DELIVER, DONE, TICKETS_STEP } from '@bernard/contracts/step/step'
import { type FeatureStanding, FeatureView } from '@bernard/orchestrator/status/feature-view'

/**
 * The ticket graph of tests that park a ticket at a gate: the core's, with a gate in place of its ending, and `report`
 * after it, so the ticket is done once the gate passes and has landed no code.
 */
export const GATED_STEPS = {
  implement: { prompt: 'implement', onPass: 'validate' },
  validate: { prompt: 'validate', onPass: 'code-review', onFail: 'implement' },
  'code-review': { prompt: 'code-review', onPass: 'pull-request', onFail: 'apply-review', onExhausted: 'pull-request' },
  'apply-review': { prompt: 'apply-review', onPass: 'code-review' },
  'pull-request': { prompt: 'pull-request', onPass: 'human-review' },
  'human-review': { gate: true, onPass: 'report' },
  report: { prompt: 'report', onPass: DONE },
} as const

/** A delivery with no step named `report`, for a pipeline whose upstream ends on one: step ids are one namespace. */
export const MERGED_DELIVERY = {
  graphs: {
    ticket: {
      steps: {
        implement: { prompt: 'implement', onPass: 'human-review' },
        'human-review': { gate: true, onPass: 'merge' },
        merge: { segment: 'merge', exits: { merged: DONE } },
      },
    },
  },
} as const

export const REVIEWED_UPSTREAM = {
  start: 'research',
  steps: {
    research: { prompt: 'research', onPass: 'spec' },
    spec: { prompt: 'spec', onPass: 'spec-review' },
    'spec-review': { gate: true, onPass: 'plan', onChanges: 'spec' },
    plan: { interactive: true, prompt: 'Plan the feature.', description: 'Plans the feature.', onPass: 'tickets' },
    tickets: { prompt: 'tickets', onPass: DELIVER },
  },
} as const

/** A pipeline whose ticket graph is {@link GATED_STEPS} unless the override declares graphs. */
export function aPipeline(override: { delivery?: Record<string, unknown> } & Record<string, unknown> = {}): Pipeline {
  return PipelineSchema.parse({
    ...override,
    delivery: { graphs: { ticket: { steps: GATED_STEPS } }, ...override.delivery },
  })
}

export const recordedPipeline = (pipeline: Pipeline): Pipeline => JSON.parse(JSON.stringify(pipeline))

/** A linear upstream graph: the given steps in order, then `tickets`, which goes to `DELIVER`. */
export function aLinearUpstream(...ids: string[]): {
  start: string
  steps: Record<string, { prompt: string; onPass: string }>
} {
  const order = [...ids, TICKETS_STEP]
  return {
    start: order[0] ?? TICKETS_STEP,
    steps: Object.fromEntries(
      order.map((step, index) => [step, { prompt: step, onPass: order[index + 1] ?? DELIVER }]),
    ),
  }
}

export function aFeature(override: Partial<FeatureStanding> = {}): FeatureView {
  return new FeatureView({
    feature: FeatureName.parse('data-12'),
    trackerKey: 'DATA-12',
    upstream: { state: 'done' },
    tickets: [],
    ...override,
  })
}
