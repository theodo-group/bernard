import { ArrowRight } from '@gravity-ui/icons'
import { Card, Chip, Table } from '@heroui/react'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { MermaidDiagram } from '#viewer/src/components/graph/mermaid.tsx'
import { AdapterLogo, PORT_ICON } from '#viewer/src/components/project/adapter-logo.tsx'
import { ChartCard, Picker } from '#viewer/src/components/project/charts.tsx'
import { useProject } from '#viewer/src/components/project/context.tsx'
import { markStepKinds, STEP_KINDS } from '#viewer/src/components/project/step-kinds.ts'
import { NONE } from '#viewer/src/format.ts'

export const Route = createFileRoute('/project/config')({
  component: Configuration,
})

const ADAPTERS = ['tracker', 'forge', 'runner', 'records', 'telemetry'] as const

function Configuration() {
  const { t } = useTranslation()
  const { config } = useProject()
  const [picked, setPicked] = useState(config.defaultPipeline ?? config.pipelines[0]?.name ?? '')
  const pipeline = config.pipelines.find(({ name }) => name === picked) ?? config.pipelines[0]
  const steps = config.steps.filter((row) => row.pipeline === pipeline?.name)
  return (
    <section aria-label={t('project.config.label')} className="flex flex-col gap-5">
      <dl aria-label={t('project.config.adapters')} className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {ADAPTERS.map((name) => {
          const Port = PORT_ICON[name]
          const type = config.adapters[name]?.type
          return (
            <Card className="gap-1.5 py-3" key={name}>
              <dt className="flex items-center gap-1.5 text-muted text-[11px] uppercase tracking-wider">
                <Port aria-hidden className="size-3.5" />
                {name}
              </dt>
              <dd className={`flex items-center gap-2 font-mono text-sm ${type ? '' : 'text-muted'}`}>
                {type && <AdapterLogo type={type} />}
                {type ?? NONE}
              </dd>
            </Card>
          )
        })}
      </dl>
      {pipeline && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <Picker
              label={t('project.config.pipeline')}
              onSelect={setPicked}
              options={config.pipelines.map(({ name }) => ({
                id: name,
                label: name === config.defaultPipeline ? t('project.config.default', { name }) : name,
              }))}
              selected={pipeline.name}
            />
          </div>
          <ChartCard subtitle={t('project.config.upstream.subtitle')} title={t('project.config.upstream.title')}>
            {pipeline.upstream.length === 0 ? (
              <p className="text-muted text-sm">{NONE}</p>
            ) : (
              <ol aria-label={t('project.config.upstream.list')} className="flex flex-wrap items-center gap-1.5">
                {pipeline.upstream.map((step, index) => (
                  <li className="flex items-center gap-1.5" key={step}>
                    {index > 0 && <ArrowRight aria-hidden className="size-3.5 text-border" />}
                    <Chip size="sm" variant="secondary">
                      <span className="font-mono">{step}</span>
                    </Chip>
                  </li>
                ))}
              </ol>
            )}
          </ChartCard>
          <div className="flex flex-col gap-4">
            {pipeline.graphs.map((graph) => (
              <ChartCard
                key={graph.name}
                subtitle={graph.description}
                title={t('project.config.graph', { name: graph.name })}
              >
                <MermaidDiagram
                  text={markStepKinds(
                    graph.mermaid,
                    steps.filter((row) => row.graph === graph.name),
                  )}
                />
                <ul
                  aria-label={t('project.config.stepKinds')}
                  className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1 text-muted text-xs"
                >
                  {Object.values(STEP_KINDS).map(({ mark, label }) => (
                    <li key={label}>
                      <span aria-hidden>{mark}</span> {t(label)}
                    </li>
                  ))}
                </ul>
              </ChartCard>
            ))}
          </div>
          <Table variant="secondary">
            <Table.ScrollContainer>
              <Table.Content aria-label={t('project.config.steps.label')}>
                <Table.Header>
                  <Table.Column isRowHeader>{t('project.config.steps.step')}</Table.Column>
                  <Table.Column>{t('project.config.steps.graph')}</Table.Column>
                  <Table.Column>{t('project.config.steps.kind')}</Table.Column>
                  <Table.Column>{t('project.config.steps.harness')}</Table.Column>
                  <Table.Column>{t('project.config.steps.model')}</Table.Column>
                  <Table.Column>{t('project.config.steps.effort')}</Table.Column>
                  <Table.Column>{t('project.config.steps.maxAttempts')}</Table.Column>
                  <Table.Column>{t('project.config.steps.prompt')}</Table.Column>
                  <Table.Column>{t('project.config.steps.scope')}</Table.Column>
                </Table.Header>
                <Table.Body>
                  {steps.map((row) => {
                    const id = `${row.graph ?? ''}/${row.step}`
                    return (
                      <Table.Row id={id} key={id}>
                        <Table.Cell className="font-mono">{row.step}</Table.Cell>
                        <Table.Cell>{row.graph ?? t('project.config.upstream.graph')}</Table.Cell>
                        <Table.Cell>{row.kind}</Table.Cell>
                        <Table.Cell>{row.harness ?? NONE}</Table.Cell>
                        <Table.Cell>{row.model ?? NONE}</Table.Cell>
                        <Table.Cell>{row.effort ?? NONE}</Table.Cell>
                        <Table.Cell className="tabular-nums">{row.maxAttempts ?? NONE}</Table.Cell>
                        <Table.Cell className="font-mono text-xs">
                          {row.prompt ?? row.skill ?? row.command ?? NONE}
                        </Table.Cell>
                        <Table.Cell className="font-mono text-xs">{row.scope?.join(', ') ?? NONE}</Table.Cell>
                      </Table.Row>
                    )
                  })}
                </Table.Body>
              </Table.Content>
            </Table.ScrollContainer>
          </Table>
        </>
      )}
    </section>
  )
}
