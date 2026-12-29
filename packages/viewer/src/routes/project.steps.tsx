import { Chip, Table } from '@heroui/react'
import { createFileRoute } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { Meter } from '#viewer/src/components/project/charts.tsx'
import { useProject } from '#viewer/src/components/project/context.tsx'
import { OutcomeBar, OutcomeLegend } from '#viewer/src/components/project/outcome-bar.tsx'
import { PipelineFlow } from '#viewer/src/components/project/pipeline-flow.tsx'
import { NONE, orNone, useFormat } from '#viewer/src/format.ts'

export const Route = createFileRoute('/project/steps')({
  component: Steps,
})

function Steps() {
  const { t } = useTranslation()
  const { aiCredits, durationOfMs, money, tokens } = useFormat()
  const project = useProject()
  const { steps } = project
  const mostRuns = Math.max(0, ...steps.map(({ attempts }) => attempts))
  return (
    <>
      <OutcomeLegend />
      <PipelineFlow project={project} />
      <Table variant="secondary">
        <Table.ScrollContainer>
          <Table.Content aria-label={t('project.steps.table')}>
            <Table.Header>
              <Table.Column isRowHeader>{t('project.steps.columns.step')}</Table.Column>
              <Table.Column>{t('project.steps.columns.runs')}</Table.Column>
              <Table.Column>{t('project.steps.columns.medianTime')}</Table.Column>
              <Table.Column>{t('project.steps.columns.inputTokens')}</Table.Column>
              <Table.Column>{t('project.steps.columns.outputTokens')}</Table.Column>
              <Table.Column>{t('project.steps.columns.costUsd')}</Table.Column>
              <Table.Column>{t('project.steps.columns.costAiCredits')}</Table.Column>
              <Table.Column>{t('project.steps.columns.outcome')}</Table.Column>
              <Table.Column>{t('project.steps.columns.interventions')}</Table.Column>
              <Table.Column>{t('project.steps.columns.models')}</Table.Column>
            </Table.Header>
            <Table.Body>
              {steps.map((profile) => (
                <Table.Row id={profile.step} key={profile.step}>
                  <Table.Cell className="font-mono">{profile.step}</Table.Cell>
                  <Table.Cell>
                    <span className="flex items-center gap-2 tabular-nums">
                      {profile.attempts}
                      <Meter className="w-12" rate={mostRuns === 0 ? 0 : profile.attempts / mostRuns} />
                    </span>
                  </Table.Cell>
                  <Table.Cell className="tabular-nums">
                    {profile.medianMs === undefined ? NONE : durationOfMs(profile.medianMs)}
                  </Table.Cell>
                  <Table.Cell className="tabular-nums">{orNone(tokens(profile.inputTokens))}</Table.Cell>
                  <Table.Cell className="tabular-nums">{orNone(tokens(profile.outputTokens))}</Table.Cell>
                  <Table.Cell className="tabular-nums">{orNone(money(profile.costUsd))}</Table.Cell>
                  <Table.Cell className="tabular-nums">{orNone(aiCredits(profile.aiCredits))}</Table.Cell>
                  <Table.Cell>
                    <OutcomeBar profile={profile} />
                  </Table.Cell>
                  <Table.Cell className="tabular-nums">{profile.interventions}</Table.Cell>
                  <Table.Cell>
                    <span className="flex flex-wrap gap-1">
                      {profile.models.length === 0
                        ? NONE
                        : profile.models.map((model) => (
                            <Chip key={model} size="sm" variant="soft">
                              {model}
                            </Chip>
                          ))}
                    </span>
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table.Content>
        </Table.ScrollContainer>
      </Table>
    </>
  )
}
