import { isDeepStrictEqual } from 'node:util'
import { type FactoryConfig, resolvePipeline } from '@bernard/contracts/config'
import { coreSlots } from '@bernard/contracts/core/slots'
import { StepId } from '@bernard/contracts/ids'
import type { DeliveryGraph } from '@bernard/contracts/pipeline/graph'
import { downstreamGraph, type Pipeline, upstreamGraph } from '@bernard/contracts/pipeline/pipeline'
import { expandGraph } from '@bernard/contracts/pipeline/segment-call'
import type { PromptContext } from '@bernard/contracts/prompt/context'
import { isLivePrompt, isSubagent, type Prompt, type PromptRecord } from '@bernard/contracts/prompt/prompt'
import { resolveSlots } from '@bernard/contracts/prompt/slots'
import type { Subagent } from '@bernard/contracts/prompt/subagent'
import { isAgent } from '@bernard/contracts/step/step'
import type { Launch, LaunchSubagent } from '@bernard/orchestrator/ports'
import { promptRecordOf } from '@bernard/orchestrator/step/request'
import type { AgentRequest } from '@bernard/orchestrator/step/step'
import { forgeContext } from '#cli/forges/context.ts'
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

interface RecordedStep {
  prompt: PromptRecord
  subagents: string[]
}

function stepProblems(config: FactoryConfig, { at, recorded }: { at: StepAt; recorded: RecordedStep }): string[] {
  const found = lookUp(config, at)
  if (typeof found === 'string') {
    return [found]
  }
  const live = found.prompt.toJSON()
  const subagents = found.subagents.map(({ name }) => name)
  return [
    ...(isDeepStrictEqual(live, recorded.prompt)
      ? []
      : [
          `the prompt of ${where(at)} was recorded with ${JSON.stringify(recorded.prompt)}, and the config now gives it ${JSON.stringify(live)}`,
        ]),
    ...(isDeepStrictEqual(subagents, recorded.subagents)
      ? []
      : [
          `the subagents of ${where(at)} were recorded as ${JSON.stringify(recorded.subagents)}, and the config now gives it ${JSON.stringify(subagents)}`,
        ]),
  ]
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
      const subagents = (step.subagents ?? []).map((subagent) =>
        typeof subagent === 'string' ? subagent : subagent.name,
      )
      return stepProblems(config, { at, recorded: { prompt: promptRecordOf(step.prompt), subagents } })
    }),
  )
  return [...new Set(problems)]
}

/** What the config's prompts read, and the slots' declaration behind it. */
export function slotsOf(config: FactoryConfig) {
  const ctx = {
    harness: TARGETS[config.harness].context,
    forge: forgeContext(config.adapters.forge),
    project: { name: config.project.name, language: config.project.language },
    paths: { features: config.paths.features, scratch: config.paths.scratch },
  }
  return { ctx, values: config.slots, declaration: { ...coreSlots, ...config.ownSlots } }
}

export function promptContext(config: FactoryConfig, onRead?: (path: string) => void): PromptContext {
  const { ctx, values, declaration } = slotsOf(config)
  return { ...ctx, slots: resolveSlots(declaration, { values, ctx, onRead }) }
}

export function launchOf(
  config: FactoryConfig,
  { pipeline, request, ctx }: { pipeline: string; request: AgentRequest; ctx: PromptContext },
): Launch {
  const at = { pipeline, graph: request.graph, step: request.ref.step }
  const problems = stepProblems(config, { at, recorded: { prompt: request.prompt, subagents: request.subagents } })
  if (problems.length > 0) {
    throw new PromptError(`${problems.join('; ')}: the session cannot start from it`)
  }
  const { prompt, subagents } = promptAt(config, at)
  return {
    prompt: prompt.text(ctx),
    decisionThreshold: decisionThresholdOf(ctx),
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

export const decisionThresholdPath = 'decisionThreshold'

function decisionThresholdOf(ctx: PromptContext): string {
  const threshold = ctx.slots[decisionThresholdPath]
  if (typeof threshold !== 'string') {
    throw new PromptError(`the slot ${decisionThresholdPath} holds no text`)
  }
  return threshold
}

/** The launch of each step of a run, whose pipeline is known only once it starts. */
export function launcher(config: FactoryConfig): {
  launchOf: (request: AgentRequest) => Launch
  runsPipeline: (name: string) => void
} {
  let pipeline: string | undefined
  let ctx: PromptContext | undefined
  return {
    launchOf: (request) => {
      if (pipeline === undefined) {
        throw new Error('the run named no pipeline before its first session')
      }
      ctx ??= promptContext(config)
      return launchOf(config, { pipeline, request, ctx })
    },
    runsPipeline: (name) => {
      pipeline = name
    },
  }
}
