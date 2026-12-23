import { CORE_HANDOFFS } from '#contracts/handoffs/index.ts'
import {
  CORE_PIPELINE_NAMES,
  CORE_SEGMENTS,
  declaredPipelines,
  withCoreSegments,
} from '#contracts/pipeline/core-pipelines.ts'
import { segmentsProblems } from '#contracts/pipeline/graph-problems.ts'
import {
  deliveryGraphs,
  downstreamGraph,
  type PipelineDefinition,
  pipelineProblems,
  upstreamGraph,
  withSegments,
} from '#contracts/pipeline/pipeline.ts'
import type { Segments } from '#contracts/pipeline/segment.ts'
import { listed } from '#contracts/problem.ts'
import { type Handoffs, isHandoff } from '#contracts/step/answer.ts'
import { handoffOf, isCall, isCommand, isGate, isInteractive, isParallel } from '#contracts/step/step.ts'
import { clashes, isRefName } from './branch-checks.ts'
import type { BranchTemplates } from './branch-naming.ts'

export type ConfigStep =
  | Segments[string]['steps'][string]
  | PipelineDefinition['upstream']['steps'][string]
  | PipelineDefinition['downstream']['steps'][string]
  | PipelineDefinition['delivery']['graphs'][string]['steps'][string]

export type CheckedConfig = {
  branches: BranchTemplates
  adapters: { records: { type: string; branch?: string }; telemetry: { type: string; branch?: string | undefined } }
  teamHarness: string
  models: { claudeCode?: { effort?: object | undefined } | undefined }
  segments: Segments
  pipelines?: Record<string, PipelineDefinition> | undefined
  handoffs: Handoffs
}

export type IssuePath = (string | number)[]
export type Issue = (message: string, path: IssuePath) => void

export const forEachDeclaredStep = (
  config: { segments: Segments; pipelines?: Record<string, PipelineDefinition> | undefined },
  visit: (step: { name: string; step: ConfigStep }, path: IssuePath) => void,
) => {
  for (const [name, segment] of Object.entries(config.segments)) {
    for (const [stepName, step] of Object.entries(segment.steps)) {
      visit({ name: stepName, step }, ['segments', name, 'steps', stepName])
    }
  }
  for (const [name, pipeline] of Object.entries(config.pipelines ?? {})) {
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
        visit({ name: stepName, step }, ['pipelines', name, ...at, 'steps', stepName])
      }
    }
  }
}

export const structureIssues = (config: CheckedConfig, issue: Issue) => {
  for (const problem of segmentsProblems(config.segments)) {
    issue(problem.message, problem.path)
  }
  for (const name of Object.keys(config.segments).filter((key) => Object.hasOwn(CORE_SEGMENTS, key))) {
    issue(`"${name}" is a segment of the core: adapt its prompts through their params and slots, not its structure`, [
      'segments',
      name,
    ])
  }
  for (const name of Object.keys(config.pipelines ?? {}).filter((key) => CORE_PIPELINE_NAMES.includes(key))) {
    issue(`"${name}" is a pipeline of the core: it cannot be declared`, ['pipelines', name])
  }
  if (config.teamHarness !== 'claude-code' && config.models.claudeCode?.effort !== undefined) {
    issue('"effort" is set on Claude Code only', ['models', 'claudeCode', 'effort'])
  }
}

const scopeIssues = (
  { name, pipeline }: { name: string; pipeline: PipelineDefinition },
  { segments, issue }: { segments: Segments; issue: Issue },
) => {
  const full = withSegments(pipeline, segments)
  const ids = new Set<string>()
  for (const graph of [upstreamGraph(full), downstreamGraph(full), ...Object.values(deliveryGraphs(full.delivery))]) {
    for (const [id, step] of Object.entries(graph.steps)) {
      if (!isGate(step) && !isParallel(step)) {
        ids.add(id)
      }
    }
  }
  for (const key of Object.keys(pipeline.scopes)) {
    if (!ids.has(key)) {
      issue(`"${key}" is not a step of this pipeline: ${listed('steps', ids)}`, ['pipelines', name, 'scopes', key])
    }
  }
}

const unansweredIssues = (
  { config, named, commands }: { config: CheckedConfig; named: Set<string>; commands: Set<string> },
  issue: Issue,
) => {
  for (const name of Object.keys(config.handoffs).filter((key) => !named.has(key))) {
    const message = commands.has(name)
      ? `"${name}" is a command step: it hands off what its result.json holds, not a handoff of \`handoffs\``
      : `no step answers with the handoff "${name}": give a step its name, or name it in a step's \`handoff\``
    issue(message, ['handoffs', name])
  }
}

export const handoffIssues = (config: CheckedConfig, issue: Issue) => {
  const segments = withCoreSegments(config.segments)
  const named = new Set<string>(['tickets'])
  const commands = new Set<string>()
  const handoff = ({ stepName, step }: { stepName: string; step: ConfigStep }, path: IssuePath) => {
    if (isCommand(step)) {
      commands.add(stepName)
    }
    if (isGate(step) || isCall(step) || isCommand(step) || isParallel(step) || isInteractive(step)) {
      return
    }
    named.add(handoffOf(stepName, step))
    if (step.handoff !== undefined && !isHandoff(step.handoff, config.handoffs)) {
      issue(`"${step.handoff}" is not a handoff: ${handoffsListed(config.handoffs)}`, [...path, 'handoff'])
    }
  }
  for (const [name, segment] of Object.entries(segments)) {
    for (const [stepName, step] of Object.entries(segment.steps)) {
      handoff({ stepName, step }, ['segments', name, 'steps', stepName])
    }
  }
  for (const [name, pipeline] of Object.entries(declaredPipelines(config.pipelines))) {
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
        handoff({ stepName, step }, ['pipelines', name, ...at, 'steps', stepName])
      }
    }
    if (pipelineProblems(pipeline, segments).length === 0) {
      scopeIssues({ name, pipeline }, { segments, issue })
    }
  }
  unansweredIssues({ config, named, commands }, issue)
}

const handoffsListed = (overlay: Handoffs) =>
  listed('handoffs', new Set([...Object.keys(CORE_HANDOFFS), ...Object.keys(overlay)]))

export const recordsIssues = (config: CheckedConfig, issue: Issue) => {
  const { type, branch } = config.adapters.records
  if (type !== 'branch' || branch === undefined) {
    return
  }
  branchIssues(config, { branch, adapter: 'records', issue })
}

export const runsIssues = (config: CheckedConfig, issue: Issue) => {
  const { telemetry, records } = config.adapters
  if (telemetry.type !== 'branch' || telemetry.branch === undefined) {
    return
  }
  if (records.type === 'branch' && records.branch !== undefined && clashes(telemetry.branch, records.branch)) {
    issue(
      `"${telemetry.branch}" clashes with "${records.branch}", which holds the records: the runs have a branch of their own`,
      ['adapters', 'telemetry', 'branch'],
    )
    return
  }
  branchIssues(config, { branch: telemetry.branch, adapter: 'telemetry', issue })
}

const branchIssues = (
  config: CheckedConfig,
  { branch, adapter, issue }: { branch: string; adapter: 'records' | 'telemetry'; issue: Issue },
) => {
  const path = ['adapters', adapter, 'branch']
  if (!isRefName(branch)) {
    issue(`"${branch}" is not a name git takes for a branch`, path)
    return
  }
  const codeBranches = [
    ...[config.branches.feature, config.branches.ticket].map(leadingFolder).filter((folder) => folder !== undefined),
    ...Object.values(declaredPipelines(config.pipelines)).map((pipeline) => pipeline.baseBranch),
  ]
  if (codeBranches.some((code) => clashes(branch, code))) {
    issue(
      `"${branch}" holds code or sits beside it: the ${adapter === 'records' ? 'records' : 'runs'} branch is neither a base branch, nor the leading folder of a branch name (see branches) or a branch under one of them`,
      path,
    )
  }
}

const leadingFolder = (template: string) => {
  const [folder = '', ...rest] = template.split('/')
  return rest.length > 0 && !folder.includes('{') ? folder : undefined
}
