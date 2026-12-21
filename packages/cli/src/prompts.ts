import { isDeepStrictEqual } from 'node:util'
import { type FactoryConfig, resolvePipeline } from '@bernard/contracts/config'
import { coreSlots } from '@bernard/contracts/core/slots'
import type { DeliveryGraph } from '@bernard/contracts/graph'
import { StepId } from '@bernard/contracts/ids'
import { downstreamGraph, type Pipeline, upstreamGraph } from '@bernard/contracts/pipeline'
import type { PromptContext } from '@bernard/contracts/prompt/context'
import { isLivePrompt, isSubagent, type Prompt, type PromptRecord } from '@bernard/contracts/prompt/prompt'
import { resolveSlots } from '@bernard/contracts/prompt/slots'
import type { Subagent } from '@bernard/contracts/prompt/subagent'
import { expandGraph } from '@bernard/contracts/segment-call'
import { isAgent } from '@bernard/contracts/step'
import type { Launch, LaunchSubagent } from '@bernard/orchestrator/ports'
import { promptRecordOf } from '@bernard/orchestrator/step/request'
import type { AgentRequest } from '@bernard/orchestrator/step/step'
import { TARGETS } from './targets.ts'

export interface StepAt {
  pipeline: string
  graph?: string | undefined
  step: StepId
}

export interface StepPrompt {
  prompt: Prompt
  subagents: Subagent[]
}

const graphsOf = (config: FactoryConfig, at: StepAt): DeliveryGraph[] | string => {
  const resolved = resolvePipeline(config, at.pipeline)
  if ('error' in resolved) {
    return resolved.error
  }
  const { pipeline } = resolved
  if (at.graph === undefined) {
    return [upstreamGraph(pipeline), downstreamGraph(pipeline)]
  }
  if (!Object.hasOwn(pipeline.delivery.graphs, at.graph)) {
    return `the pipeline "${at.pipeline}" declares no graph "${at.graph}"`
  }
  return [expandGraph(pipeline.delivery, at.graph)]
}

const where = (at: StepAt) =>
  `step "${at.step}" of ${at.graph === undefined ? '' : `the graph "${at.graph}" of `}the pipeline "${at.pipeline}"`

function lookUp(config: FactoryConfig, at: StepAt): StepPrompt | string {
  const graphs = graphsOf(config, at)
  if (typeof graphs === 'string') {
    return graphs
  }
  const step = graphs
    .map((graph) => (Object.hasOwn(graph.steps, at.step) ? graph.steps[at.step] : undefined))
    .find((found) => found !== undefined)
  if (step === undefined) {
    return `the config has no ${where(at)}`
  }
  if (!isAgent(step) || !isLivePrompt(step.prompt)) {
    return `${where(at)} is no longer an agent step in the config`
  }
  return { prompt: step.prompt, subagents: (step.subagents ?? []).filter(isSubagent) }
}

export class PromptError extends Error {}

export function promptAt(config: FactoryConfig, at: StepAt): StepPrompt {
  const found = lookUp(config, at)
  if (typeof found === 'string') {
    throw new PromptError(found)
  }
  return found
}

function promptProblem(config: FactoryConfig, { at, recorded }: { at: StepAt; recorded: PromptRecord }) {
  const found = lookUp(config, at)
  if (typeof found === 'string') {
    return found
  }
  const live = found.prompt.toJSON()
  return isDeepStrictEqual(live, recorded)
    ? undefined
    : `the prompt of ${where(at)} was recorded with ${JSON.stringify(recorded)}, and the config now gives it ${JSON.stringify(live)}`
}

export function recordedPromptProblems(
  config: FactoryConfig,
  recorded: { name: string; pipeline: Pipeline },
): string[] {
  const { name, pipeline } = recorded
  const located: { graph?: string; steps: DeliveryGraph['steps'] }[] = [
    upstreamGraph(pipeline),
    downstreamGraph(pipeline),
    ...Object.keys(pipeline.delivery.graphs).map((graph) => ({ graph, ...expandGraph(pipeline.delivery, graph) })),
  ]
  const problems = located.flatMap(({ graph, steps }) =>
    Object.entries(steps).flatMap(([id, step]) => {
      if (!isAgent(step)) {
        return []
      }
      const at = { pipeline: name, graph, step: StepId.parse(id) }
      return promptProblem(config, { at, recorded: promptRecordOf(step.prompt) }) ?? []
    }),
  )
  return [...new Set(problems)]
}

export function promptContext(config: FactoryConfig): PromptContext {
  const ctx = {
    harness: TARGETS[config.harness].context,
    project: { name: config.project.name, language: config.project.language },
    paths: { features: config.paths.features, scratch: config.paths.scratch },
  }
  return { ...ctx, slots: resolveSlots({ ...coreSlots, ...config.ownSlots }, { values: config.slots, ctx }) }
}

export function launchOf(
  config: FactoryConfig,
  { pipeline, request, ctx }: { pipeline: string; request: AgentRequest; ctx: PromptContext },
): Launch {
  const at = { pipeline, graph: request.graph, step: request.step }
  const problem = promptProblem(config, { at, recorded: request.prompt })
  if (problem !== undefined) {
    throw new PromptError(`${problem}: the session cannot start from it`)
  }
  const { prompt, subagents } = promptAt(config, at)
  return {
    prompt: prompt.text(ctx),
    subagents: subagents.map(
      ({ name, description, tools, model, prompt: own }): LaunchSubagent => ({
        name,
        description,
        ...(tools === undefined ? {} : { tools }),
        ...(model === undefined ? {} : { model }),
        prompt: own.text(ctx),
      }),
    ),
  }
}
