import { Chip, Table } from '@heroui/react'
import { createFileRoute } from '@tanstack/react-router'
import { Meter } from '#viewer/src/components/project/charts.tsx'
import { useProject } from '#viewer/src/components/project/context.tsx'
import { OutcomeBar, OutcomeLegend } from '#viewer/src/components/project/outcome-bar.tsx'
import { PipelineFlow } from '#viewer/src/components/project/pipeline-flow.tsx'
import { NONE, orNone, useFormat } from '#viewer/src/format.ts'

export const Route = createFileRoute('/project/steps')({
  component: Steps,
})

function Steps() {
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
          <Table.Content aria-label="Steps profile">
            <Table.Header>
              <Table.Column isRowHeader>Step</Table.Column>
              <Table.Column>Runs</Table.Column>
              <Table.Column>Median time</Table.Column>
              <Table.Column>Input tokens</Table.Column>
              <Table.Column>Output tokens</Table.Column>
              <Table.Column>Cost (USD)</Table.Column>
              <Table.Column>Cost (AI credits)</Table.Column>
              <Table.Column>Outcome</Table.Column>
              <Table.Column>Interventions</Table.Column>
              <Table.Column>Models</Table.Column>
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
