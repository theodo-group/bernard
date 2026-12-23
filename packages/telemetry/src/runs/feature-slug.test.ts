import { AttemptId, BranchName, FeatureName, HandoffName, StepId } from '@bernard/contracts/ids'
import { PipelineSchema } from '@bernard/contracts/pipeline/pipeline'
import { parseTraceLine } from '@bernard/contracts/record/trace'
import { describe, expect, it } from 'vitest'
import type { PastTraceEvent, TraceEvent } from '#telemetry/trace.ts'
import { featureSlug } from './feature-slug.ts'

const at = '2026-01-01T00:00:00.000Z'
const feature = FeatureName.parse('372')
const step = StepId.parse('plan')

const planStartedOn = (branch: string): TraceEvent => ({
  type: 'step.start',
  at,
  where: 'worktree',
  step,
  attempt: 1,
  request: {
    feature,
    step,
    prompt: { params: {} },
    subagents: [],
    handoff: HandoffName.parse('plan'),
    attempt: 1,
    branch: BranchName.parse(branch),
    baseBranch: BranchName.parse('main'),
  },
  attemptId: AttemptId.parse('worktree/01'),
  supervisor: 'none',
})

const pipeline = (branches?: { feature: string; ticket: string }): TraceEvent => ({
  type: 'run.pipeline',
  at,
  pipelineName: 'main',
  pipeline: PipelineSchema.parse({}),
  ...(branches !== undefined && { branches }),
})

const read = (events: TraceEvent[]): PastTraceEvent[] =>
  events.flatMap((event) => parseTraceLine(JSON.stringify(event)) ?? [])

describe('the slug of a feature, read from its branch', () => {
  it('is read with the default template when the trace holds none', () => {
    expect(featureSlug(feature, read([pipeline(), planStartedOn('feat/372-branch-names')]))).toBe('branch-names')
  })

  it('is read with the template the run was started with', () => {
    const events = [
      pipeline({ feature: 'feature/{feature}_{slug}', ticket: 'feature/{feature}.{ticket}' }),
      planStartedOn('feature/372_branch-names'),
    ]

    expect(featureSlug(feature, read(events))).toBe('branch-names')
  })

  it('is none while the feature branch is unnamed', () => {
    expect(featureSlug(feature, read([pipeline(), planStartedOn('feat/372')]))).toBeUndefined()
  })
})
