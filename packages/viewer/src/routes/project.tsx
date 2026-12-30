import { ArrowsRotateRight } from '@gravity-ui/icons'
import { Alert, Button, Tabs } from '@heroui/react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Outlet, useLocation } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ProjectFilters } from '#viewer/shared/project.ts'
import { projectQuery } from '#viewer/src/api.ts'
import { Loading } from '#viewer/src/components/bernard/loading.tsx'
import { ProjectContext } from '#viewer/src/components/project/context.tsx'
import { ExportMenu } from '#viewer/src/components/project/export-menu.tsx'
import { Filters, lastWeek } from '#viewer/src/components/project/filters.tsx'
import { featureOptions } from '#viewer/src/feature-label.ts'

export const Route = createFileRoute('/project')({
  component: ProjectPage,
})

const TABS = [
  { id: 'overview', label: 'project.tabs.overview', to: '/project' },
  { id: 'steps', label: 'project.tabs.steps', to: '/project/steps' },
  { id: 'config', label: 'project.tabs.config', to: '/project/config' },
] as const

function ProjectPage() {
  const { t } = useTranslation()
  const [filters, setFilters] = useState<ProjectFilters>(lastWeek)
  // The server keeps the records it read for this reading: a filter reuses them, a Refresh starts a new reading.
  const reading = useRef(crypto.randomUUID())
  const {
    data: project,
    error,
    isFetching,
  } = useQuery({
    ...projectQuery(filters, () => reading.current),
    placeholderData: keepPreviousData,
  })
  const queryClient = useQueryClient()
  // `/project/<tab>`: the overview is the project's index page.
  const page = useLocation({ select: (location) => location.pathname.split('/')[2] || 'overview' })
  const tab = TABS.find(({ id }) => id === page)?.id ?? 'overview'
  const { totals } = project ?? {}
  const steps = [...new Set([...(project?.config.steps ?? []), ...(project?.steps ?? [])].map(({ step }) => step))]
  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3 px-5 pt-4 pb-3">
        <div className="flex flex-col gap-0.5">
          <h2 className="font-semibold text-xl tracking-tight">{t('project.title')}</h2>
          <p className="text-muted text-sm">
            {totals
              ? t('project.summary', {
                  features: t('project.counts.features', { count: totals.features }),
                  attempts: t('project.counts.attempts', { count: totals.attempts }),
                  tickets: t('project.counts.tickets', { done: totals.ticketsDone, count: totals.ticketsTotal }),
                })
              : t('project.reading')}
          </p>
        </div>
        <div className="ms-auto flex flex-wrap items-end gap-3">
          {tab !== 'config' && (
            <Filters
              filters={filters}
              onFilters={setFilters}
              steps={steps}
              features={featureOptions(project?.features ?? [], filters.features?.[0])}
            />
          )}
          {tab !== 'config' && <ExportMenu filters={filters} reading={() => reading.current} />}
          <Button
            isPending={isFetching}
            onPress={() => {
              reading.current = crypto.randomUUID()
              return queryClient.invalidateQueries({ queryKey: ['project'] })
            }}
            size="sm"
            variant="secondary"
          >
            <ArrowsRotateRight />
            {t('project.refresh')}
          </Button>
        </div>
      </div>
      <Tabs className="flex flex-1 flex-col" selectedKey={tab} variant="secondary">
        <Tabs.ListContainer className="border-separator border-b px-5">
          <Tabs.List aria-label={t('project.tabs.label')} className="w-max min-w-0">
            {TABS.map(({ id, label, to }) => (
              <Tabs.Tab className="w-auto" href={{ to }} id={id} key={id}>
                {t(label)}
                <Tabs.Indicator />
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs.ListContainer>
        <Tabs.Panel className="flex flex-1 flex-col gap-5 p-5 lg:p-6" id={tab}>
          {error && (
            <Alert status="danger">
              <Alert.Content>
                <Alert.Description>{error.message}</Alert.Description>
              </Alert.Content>
            </Alert>
          )}
          {project === undefined ? (
            !error && <Loading size="block" />
          ) : (
            <ProjectContext value={project}>
              <Outlet />
            </ProjectContext>
          )}
        </Tabs.Panel>
      </Tabs>
    </div>
  )
}
