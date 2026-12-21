import type { FactoryConfig } from './config.ts'
import type { ConfigStep, Issue, IssuePath } from './config-checks.ts'
import { withCoreSegments } from './core-pipelines.ts'
import { type PipelineDefinition, pipelineProblems } from './pipeline.ts'
import type { Segments } from './segment.ts'
import type { Effort, ModelTier } from './step.ts'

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
  for (const [name, segment] of Object.entries(config.segments)) {
    for (const [stepName, step] of Object.entries(segment.steps)) {
      tier(step, ['segments', name, 'steps', stepName])
    }
  }
  for (const [name, pipeline] of Object.entries(config.pipelines ?? {})) {
    for (const problem of pipelineProblems(pipeline, segments)) {
      issue(problem.message, ['pipelines', name, ...problem.path])
    }
    const graphs: [string[], Record<string, ConfigStep>][] = [
      [['upstream'], pipeline.upstream.steps],
      [['downstream'], pipeline.downstream.steps],
      ...Object.entries(pipeline.delivery.graphs).map(([graphName, graph]): [string[], Record<string, ConfigStep>] => [
        ['delivery', 'graphs', graphName],
        graph.steps,
      ]),
    ]
    for (const [at, steps] of graphs) {
      for (const [stepName, step] of Object.entries(steps)) {
        tier(step, ['pipelines', name, ...at, 'steps', stepName])
      }
    }
  }
}
