import { ArrowRight, Layers } from '@gravity-ui/icons'
import { type ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Project, StepProfile, StepRow } from '#viewer/shared/project.ts'
import { useFormat } from '#viewer/src/format.ts'
import { ChartCard, Picker } from './charts.tsx'
import { OutcomeBar } from './outcome-bar.tsx'
import { STEP_KINDS } from './step-kinds.ts'

/** How a step fares, from the share of its first attempts not passed: the stripe down its node's left edge. */
function healthOf(profile: StepProfile | undefined): string {
  if (profile === undefined || profile.attempts === 0) {
    return 'before:bg-border'
  }
  if (profile.notPassedRate >= 0.25) {
    return 'before:bg-danger'
  }
  return profile.notPassedRate > 0.1 ? 'before:bg-warning' : 'before:bg-success'
}

function FlowNode({
  name,
  row,
  profile,
}: {
  name: string
  row: StepRow | undefined
  profile: StepProfile | undefined
}) {
  const { t } = useTranslation()
  const { durationOfMs } = useFormat()
  const Icon = row?.stepKind ? STEP_KINDS[row.stepKind].Icon : Layers
  const kindLabel = row?.stepKind ? t(STEP_KINDS[row.stepKind].label) : (row?.kind ?? t('project.flow.step'))
  const ran = profile !== undefined && profile.attempts > 0
  const tier = [row?.model, row?.effort].filter(Boolean).join(' · ')
  return (
    <div
      className={[
        'relative flex min-w-36 flex-col gap-2 overflow-hidden rounded-xl border px-3 py-2.5',
        'before:absolute before:inset-y-0 before:left-0 before:w-[3px]',
        healthOf(profile),
        ran ? 'border-separator bg-surface' : 'border-dashed border-separator text-muted',
      ].join(' ')}
      data-step={name}
    >
      <div className="flex items-center gap-1.5">
        <Icon aria-label={kindLabel} className="size-3.5 shrink-0 text-muted" />
        <span className="font-medium font-mono text-sm">{name}</span>
      </div>
      {tier && <span className="-mt-1 text-muted text-xs">{tier}</span>}
      {ran ? (
        <>
          <div className="flex items-baseline gap-2 text-xs tabular-nums">
            <span className="font-semibold text-sm">{profile.attempts}</span>
            <span className="text-muted">{t('project.flow.runs', { count: profile.attempts })}</span>
            {profile.medianMs !== undefined && (
              <span className="ms-auto text-muted">
                {t('project.flow.median', { duration: durationOfMs(profile.medianMs) })}
              </span>
            )}
          </div>
          <OutcomeBar profile={profile} />
        </>
      ) : (
        <span className="text-xs">{t('project.flow.noRuns')}</span>
      )}
    </div>
  )
}

const Arrow = () => <ArrowRight aria-hidden className="size-4 shrink-0 self-center text-border" />

function Lane({ badge, title, children }: { badge: string; title?: string | undefined; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5">
      <header className="flex flex-wrap items-baseline gap-2">
        <span className="rounded-md bg-default px-1.5 py-0.5 font-mono font-semibold text-xs">{badge}</span>
        {title && <span className="text-muted text-xs">{title}</span>}
      </header>
      <div className="flex flex-wrap items-stretch gap-1.5">{children}</div>
    </section>
  )
}

/** The default pipeline, or another one picked, drawn as the flow of its steps, each with its figures from the records. */
export function PipelineFlow({ project }: { project: Project }) {
  const { t } = useTranslation()
  const { pipelines, steps: rows, defaultPipeline } = project.config
  const [picked, setPicked] = useState(defaultPipeline ?? pipelines[0]?.name ?? '')
  const pipeline = pipelines.find(({ name }) => name === picked) ?? pipelines[0]
  if (pipeline === undefined) {
    return null
  }
  const profileOf = (step: string) => project.steps.find((profile) => profile.step === step)
  const rowOf = (step: string, graph?: string) =>
    rows.find((row) => row.pipeline === pipeline.name && row.graph === graph && row.step === step)
  const node = (step: string, graph?: string) => (
    <FlowNode key={step} name={step} profile={profileOf(step)} row={rowOf(step, graph)} />
  )
  const chain = (nodes: ReactNode[]) =>
    nodes.length === 0
      ? [
          <span className="text-muted text-xs" key="none">
            {t('project.flow.noSteps')}
          </span>,
        ]
      : nodes.flatMap((child, index) => (index === 0 ? [child] : [<Arrow key={`arrow-${index}`} />, child]))
  return (
    <ChartCard
      action={
        pipelines.length > 1 && (
          <Picker
            label={t('project.flow.pipeline')}
            onSelect={setPicked}
            options={pipelines.map(({ name }) => ({ id: name, label: name }))}
            selected={pipeline.name}
          />
        )
      }
      subtitle={t('project.flow.subtitle')}
      title={t('project.flow.title')}
    >
      <div className="flex flex-col gap-5">
        {pipeline.upstream.length > 0 && (
          <Lane badge={t('project.flow.feature')} title={t('project.flow.oncePerFeature')}>
            {chain(pipeline.upstream.map((step) => node(step)))}
          </Lane>
        )}
        {pipeline.graphs.map((graph) => (
          <Lane badge={graph.name} key={graph.name} title={graph.description ?? t('project.flow.oncePerTicket')}>
            {chain(
              rows
                .filter((row) => row.pipeline === pipeline.name && row.graph === graph.name)
                .map((row) => node(row.step, graph.name)),
            )}
          </Lane>
        ))}
      </div>
    </ChartCard>
  )
}
