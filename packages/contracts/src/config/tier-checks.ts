import type { FactoryConfig } from '#contracts/config.ts'
import { withCoreSegments } from '#contracts/pipeline/core-pipelines.ts'
import { type PipelineDefinition, pipelineProblems } from '#contracts/pipeline/pipeline.ts'
import type { Segments } from '#contracts/pipeline/segment.ts'
import type { Effort, ModelTier } from '#contracts/step/step.ts'
import { type ConfigStep, forEachDeclaredStep, type Issue, type IssuePath } from './config-checks.ts'

/** The `models.<harness>` key that lacks the tier, or `undefined` when the harness maps it. Claude Code's defaults cover every tier. */
export function modelMissing(
  config: Pick<FactoryConfig, 'harness' | 'models'>,
  tier: ModelTier,
): `models.${'pi' | 'copilot'}` | undefined {
  if (config.harness === 'claude-code') {
    return undefined
  }
  const key = config.harness
  return config.models[key]?.[tier] === undefined ? `models.${key}` : undefined
}

function effortUnsupported(config: Pick<FactoryConfig, 'teamHarness'>, step: { effort?: Effort | undefined }): boolean {
  return config.teamHarness !== 'claude-code' && step.effort !== undefined
}

type TieredConfig = Pick<FactoryConfig, 'harness' | 'teamHarness' | 'models'> & {
  segments: Segments
  pipelines?: Record<string, PipelineDefinition> | undefined
}

export const tierIssues = (config: TieredConfig, issue: Issue) => {
  const segments = withCoreSegments(config.segments)
  const tier = (step: ConfigStep, path: IssuePath) => {
    const model = 'model' in step ? step.model : undefined
    const missing = model === undefined ? undefined : modelMissing(config, model)
    if (missing !== undefined) {
      issue(`"${model}" has no model in ${missing}`, [...path, 'model'])
    }
    if ('effort' in step && effortUnsupported(config, step)) {
      issue('"effort" is set on Claude Code only', [...path, 'effort'])
    }
  }
  for (const [name, pipeline] of Object.entries(config.pipelines ?? {})) {
    for (const problem of pipelineProblems(pipeline, segments)) {
      issue(problem.message, ['pipelines', name, ...problem.path])
    }
  }
  forEachDeclaredStep(config, ({ step }, path) => tier(step, path))
}
