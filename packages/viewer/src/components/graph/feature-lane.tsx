import type { DeliveryGraph } from '@bernard/contracts/pipeline/graph'
import { isParallel, type StepKind, stepKind } from '@bernard/contracts/step/step'
import { isIn } from '@bernard/telemetry/runs/lanes'
import { useTranslation } from 'react-i18next'
import { featureLabel } from '#viewer/shared/labels.ts'
import { WaitActions } from '#viewer/src/components/actions/wait-actions.tsx'
import { useRun } from '#viewer/src/run/current-run.ts'
import type { PlacedDecision } from '#viewer/src/run/decisions/decisions.ts'
import { inScope, scopeOf } from '#viewer/src/run/decisions/scope.ts'
import { featureGraphs, graphLayout } from '#viewer/src/run/derive.ts'
import { isInLane } from '#viewer/src/run/lanes.ts'
import { ranKind, ranSteps } from '#viewer/src/run/ran-steps.ts'
import { inFlight } from '#viewer/src/run/work.ts'
import { Detours, DoneBox, Flow, Lane, LaneBadge, WorkChip } from './pipeline.tsx'
import { ParallelNode, StepNode } from './step-node.tsx'

/**
 * The feature's own steps: the upstream graph, its main path to DELIVER then its detours, then the downstream graph,
 * drawn like a ticket's, its main path to DONE, which runs once every ticket is done. An upstream with no `tickets`
 * step ends the feature: its main path leads to DONE, with no downstream.
 */
export function FeatureLane({ decisions }: { decisions: PlacedDecision[] }) {
  const { view, live } = useRun()
  const { t } = useTranslation()
  const { start, attempts, actors } = view
  if (!start) {
    return null
  }
  const paths = actors.feature ?? []
  const graphs = start.pipeline && featureGraphs(start.pipeline)
  const work = live ? inFlight(view) : []
  const own = attempts.filter((a) => a.ticket === undefined)
  const decided = (step: string) => inScope(decisions, scopeOf({ step }))

  const stepNode = (
    step: string,
    { kind, detour, parallelStep }: { kind: StepKind; detour?: boolean | undefined; parallelStep?: string | undefined },
  ) => (
    <StepNode
      attempts={own.filter((a) => a.step === step)}
      current={parallelStep === undefined ? isIn(paths, step) : isInLane(paths, { parallelStep, lane: step })}
      decisions={decided(step)}
      detour={detour}
      kind={kind}
      key={step}
      name={step}
      work={isIn(paths, step) ? work : undefined}
    />
  )
  const drawn = (graph: Pick<DeliveryGraph, 'start' | 'steps'>, done?: boolean) => {
    const { path, detours, lanes } = graphLayout(graph)
    const kindOf = (step: string) => {
      const declared = graph.steps[step]
      if (declared === undefined || isParallel(declared)) {
        throw new Error(`"${step}" is not a plain step of the graph`)
      }
      return stepKind(declared)
    }
    const node = (step: string, options: { detour?: boolean; parallelStep?: string } = {}) =>
      stepNode(step, { ...options, kind: kindOf(step) })
    const laneNode = (step: string) => {
      const inside = lanes[step]
      return inside === undefined ? (
        node(step)
      ) : (
        <ParallelNode current={isIn(paths, step)} key={step} name={step} work={isIn(paths, step) ? work : undefined}>
          {inside.map((lane) => node(lane, { parallelStep: step }))}
        </ParallelNode>
      )
    }
    const taken = detours.filter(
      (step) => isIn(paths, step) || own.some((a) => a.step === step) || decided(step).length > 0,
    )
    return (
      <>
        <Flow>{[...path.map(laneNode), ...(done ? [<DoneBox done={paths.includes('done')} key="DONE" />] : [])]}</Flow>
        <Detours
          node={(step, options) => (lanes[step] === undefined ? node(step, options) : laneNode(step))}
          taken={taken}
          untaken={detours.filter((step) => !taken.includes(step))}
        />
      </>
    )
  }

  return (
    <Lane
      head={
        <>
          <LaneBadge>{t('common.lane.feature')}</LaneBadge>
          <span className="font-medium">{featureLabel(view.feature, view.slug).name}</span>
          <span className="text-muted text-xs">{paths.join(', ')}</span>
          <WorkChip work={work} />
        </>
      }
    >
      {graphs ? (
        <>
          {drawn(graphs.upstream, graphs.downstream === undefined)}
          {graphs.downstream && (
            <>
              <span className="text-muted text-xs">{t('feature.graph.downstream')}</span>
              {drawn(graphs.downstream, true)}
            </>
          )}
        </>
      ) : (
        <Flow>{ranSteps(own).map((step) => stepNode(step, { kind: ranKind(own, step) }))}</Flow>
      )}
      <WaitActions />
    </Lane>
  )
}
