import type { FactoryConfig } from '@bernard/contracts/config'
import { passPath } from '@bernard/contracts/pipeline/graph'
import { deliveryGraphs, type Pipeline, upstreamGraph, withSegments } from '@bernard/contracts/pipeline/pipeline'
import type { Prompt, PromptRecord } from '@bernard/contracts/prompt/prompt'
import { type DeliveryStep, isCommand, isGate, isInteractive, isParallel, stepKind } from '@bernard/contracts/step/step'
import { promptRecordOf } from '@bernard/orchestrator/step/request'
import type { Project, StepRow } from '@bernard/viewer/shared/project'
import { machinesOf } from '#cli/session/machines.ts'

type Row = Omit<StepRow, 'pipeline' | 'graph' | 'harness' | 'scope'>

function rowOf(step: DeliveryStep, id: string): Row {
  if (isGate(step)) {
    return { step: id, kind: 'gate', stepKind: 'human' }
  }
  if (isParallel(step)) {
    return { step: id, kind: 'parallel' }
  }
  if (isCommand(step)) {
    return { step: id, kind: 'command', stepKind: 'command', command: 'script' in step ? step.script : step.command }
  }
  const { model, effort } = step
  return {
    step: id,
    ...(isInteractive(step)
      ? { kind: 'interactive' as const, skill: id }
      : { kind: 'agent' as const, prompt: promptLabel(step.prompt) }),
    stepKind: stepKind(step),
    ...(model !== undefined && { model }),
    ...(effort !== undefined && { effort }),
  }
}

function promptLabel(prompt: Prompt | PromptRecord): string {
  const recorded = promptRecordOf(prompt)
  if ('freeText' in recorded) {
    return 'free text'
  }
  const { params } = recorded
  return typeof params === 'object' && params !== null && Object.keys(params).length === 0
    ? 'no params'
    : JSON.stringify(params)
}

function upstreamOrder(pipeline: Pipeline): [string, DeliveryStep][] {
  const upstream = upstreamGraph(pipeline)
  const { path, rest } = passPath(upstream)
  return [...path, ...rest].flatMap((id) => {
    const step = upstream.steps[id]
    return step === undefined ? [] : [[id, step]]
  })
}

function stepRows(name: string, { config, pipeline }: { config: FactoryConfig; pipeline: Pipeline }): StepRow[] {
  const placed = (row: Row, graph?: string): StepRow => ({
    pipeline: name,
    ...(graph !== undefined && { graph }),
    ...row,
    ...(row.kind === 'agent' && { harness: config.harness }),
    ...(pipeline.scopes[row.step] !== undefined && { scope: pipeline.scopes[row.step]?.write }),
  })
  const upstream = upstreamOrder(pipeline).map(([id, step]) => placed(rowOf(step, id)))
  const delivery = Object.entries(deliveryGraphs(pipeline.delivery)).flatMap(([graph, { steps, maxFailures }]) =>
    Object.entries(steps).map(([id, step]) => {
      const failures = isGate(step) || isParallel(step) ? undefined : (step.maxFailures ?? maxFailures)
      return placed({ ...rowOf(step, id), ...(failures !== undefined && { maxAttempts: failures + 1 }) }, graph)
    }),
  )
  return [...upstream, ...delivery]
}

/**
 * The project page's config summary: the pipelines, their graphs drawn, the steps, and each adapter's type alone, so
 * that no URL, token, branch or template of the adapters reaches the viewer. A step's command is shown as written: a
 * command takes its secrets from the environment.
 */
export function configSummary(config: FactoryConfig): Project['config'] {
  const pipelines = Object.entries(config.pipelines).map(([name, definition]) => ({
    name,
    pipeline: withSegments(definition, config.segments),
  }))
  const { tracker, forge, runner, records, telemetry } = config.adapters
  return {
    defaultPipeline: config.defaultPipeline,
    pipelines: pipelines.map(({ name, pipeline }) => {
      const { tickets } = machinesOf(pipeline)
      return {
        name,
        upstream: upstreamOrder(pipeline).map(([id]) => id),
        graphs: Object.entries(pipeline.delivery.graphs).map(([graph, { description }]) => ({
          name: graph,
          ...(description !== undefined && { description }),
          mermaid: tickets[graph]?.mermaid ?? '',
        })),
      }
    }),
    steps: pipelines.flatMap(({ name, pipeline }) => stepRows(name, { config, pipeline })),
    adapters: {
      ...(tracker !== undefined && { tracker: { type: tracker.type } }),
      forge: { type: forge.type },
      ...(runner !== undefined && { runner: { type: runner.type } }),
      records: { type: records.type },
      telemetry: { type: telemetry.type },
    },
  }
}
