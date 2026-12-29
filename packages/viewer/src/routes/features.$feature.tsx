import { latestRun, runsOfFeature } from '@bernard/telemetry/runs/features'
import { Alert, Chip, ListBox, Select, Tabs } from '@heroui/react'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link, Outlet, useLocation, useNavigate } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { featureLabel } from '#viewer/shared/labels.ts'
import { runsQuery } from '#viewer/src/api.ts'
import { ResumeAction } from '#viewer/src/components/actions/resume-action.tsx'
import { StopAction } from '#viewer/src/components/actions/stop-action.tsx'
import { AttemptDrawer } from '#viewer/src/components/attempt/drawers.tsx'
import { Loading } from '#viewer/src/components/bernard/loading.tsx'
import type { Mood } from '#viewer/src/components/bernard/looks.tsx'
import { Bernard } from '#viewer/src/components/bernard.tsx'
import { DecisionsPanel } from '#viewer/src/components/decisions/panel.tsx'
import { PipelineStat, Stat } from '#viewer/src/components/stat.tsx'
import { STATUS, type Status, StatusChip } from '#viewer/src/components/status.tsx'
import { runStarterLabel } from '#viewer/src/feature-filter.ts'
import { useFormat, useNow } from '#viewer/src/format.ts'
import { RunProvider } from '#viewer/src/run/context.tsx'
import { useRun } from '#viewer/src/run/current-run.ts'
import { runDecisions } from '#viewer/src/run/decisions/decisions.ts'
import { runPeaks } from '#viewer/src/run/peak.ts'
import { usageLabel, usageOf } from '#viewer/src/run/usage.ts'

/** What the feature's page shows: a run picked, the attempt its drawer opens, and the decisions its panel lists: the run's, or those of a step, `ticket-01/implement`. */
interface FeatureSearch {
  run?: string
  attempt?: string
  decisions?: true | string
}

// The search parser reads `?attempt=01` as a string but `?attempt=1` as a number: an id is either.
const asId = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? String(value) : undefined)

export const Route = createFileRoute('/features/$feature')({
  validateSearch: (search: Record<string, unknown>): FeatureSearch => ({
    run: asId(search.run),
    attempt: asId(search.attempt),
    ...((search.decisions === true || typeof search.decisions === 'string') && { decisions: search.decisions }),
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(runsQuery),
  component: FeaturePage,
})

function FeaturePage() {
  const { feature } = Route.useParams()
  const { run } = Route.useSearch()
  const { data: runs } = useQuery(runsQuery)
  const found =
    runs !== undefined && runsOfFeature(runs, feature).some((one) => one.id === (run ?? latestRun(runs, feature)?.id))
  if (runs !== undefined && !found) {
    return <RunNotFound feature={feature} />
  }
  return (
    <RunProvider feature={feature} run={run}>
      <RunHeader />
      <RunTabs />
      <RunDrawers />
    </RunProvider>
  )
}

function RunNotFound({ feature }: { feature: string }) {
  const { data: runs = [] } = useQuery(runsQuery)
  const newest = latestRun(runs, feature)
  return (
    <div className="p-5">
      <Alert status="warning">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>Run introuvable</Alert.Title>
          <Alert.Description>
            {newest ? (
              <Link params={{ feature }} search={{ run: undefined }} to="/features/$feature">
                Voir le dernier run de {feature} : {newest.id}
              </Link>
            ) : (
              <Link to="/">Retour aux fonctionnalités</Link>
            )}
          </Alert.Description>
        </Alert.Content>
      </Alert>
    </div>
  )
}

/** A run at rest waits for someone, whether it failed or asks. */
const MOOD: Partial<Record<Status, Mood>> = {
  preparing: 'happy',
  running: 'fired-up',
  done: 'starry',
  stalled: 'impatient',
}

function RunHeader() {
  const format = useFormat()
  const { day, duration, memory } = format
  const { view, status, live, resuming, supersededBy } = useRun()
  const { feature } = Route.useParams()
  const now = useNow(live)
  const delivered = view.tickets.filter((t) => view.done.has(t.id)).length
  const peaks = runPeaks(view.attempts)

  return (
    <div className="flex flex-col gap-3 px-5 pt-3 pb-3">
      <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
        <div className="flex min-w-0 flex-col gap-1">
          <Link className="text-muted text-xs hover:text-accent" to="/">
            ← Fonctionnalités
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-semibold text-xl tracking-tight">{featureLabel(view.feature, view.slug).name}</h2>
            {view.slug && <span className="font-mono text-muted text-sm">{view.feature}</span>}
            <StatusChip live={live} status={status} />
            {MOOD[status] && <Bernard className="-my-3 mx-2 size-14" mood={MOOD[status]} working={live} />}
            {resuming !== undefined && (
              <Chip color="accent" size="sm" variant="soft">
                <Loading size="line" />
                <Chip.Label>reprise en cours · process {resuming.pid}</Chip.Label>
              </Chip>
            )}
            <RunSelect />
            <ResumeAction />
            <StopAction />
          </div>
        </div>
        <dl className="ms-auto flex flex-wrap items-stretch gap-y-3 [&>div]:px-5 [&>div:first-child]:ps-0 sm:divide-x sm:divide-separator">
          <PipelineStat name={view.start?.pipelineName} />
          <Stat label="démarré">{day(view.start?.at)}</Stat>
          <Stat label="durée">{duration({ from: view.start?.at, to: view.end?.at }, now) || '–'}</Stat>
          <Stat label="usage">{usageLabel(usageOf(view.attempts), format) || '–'}</Stat>
          {peaks.length > 0 && (
            <Stat label="pic mémoire">
              <span className="flex flex-col gap-0.5">
                {peaks.map(({ machine, bytes }) => (
                  <span key={`${machine.runner} ${machine.platform} ${machine.method}`}>
                    {memory(bytes)}{' '}
                    <span className="font-mono font-normal text-muted text-xs">
                      {machine.runner} · {machine.platform} · {machine.method}
                    </span>
                  </span>
                ))}
                <span className="font-normal text-muted text-xs">upper bound: attempts rarely peak together</span>
              </span>
            </Stat>
          )}
          <Stat label="tickets livrés">
            {view.tickets.length ? (
              <span className="flex flex-col gap-1.5">
                <span>
                  {delivered} <span className="font-normal text-muted">/ {view.tickets.length}</span>
                </span>
                <span aria-hidden className="block h-1 w-20 overflow-hidden rounded-full bg-default">
                  <span
                    className="progress-fill block h-full rounded-full bg-success"
                    style={{ transform: `scaleX(${delivered / view.tickets.length})` }}
                  />
                </span>
              </span>
            ) : (
              '–'
            )}
          </Stat>
        </dl>
      </div>
      {supersededBy !== undefined && (
        <Alert status="accent">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Description>
              <Link params={{ feature }} search={{ run: undefined }} to="/features/$feature">
                Repris par {supersededBy} →
              </Link>
            </Alert.Description>
          </Alert.Content>
        </Alert>
      )}
    </div>
  )
}

function RunSelect() {
  const { day, duration } = useFormat()
  const { t } = useTranslation()
  const { id } = useRun()
  const { feature } = Route.useParams()
  const { run: picked } = Route.useSearch()
  const navigate = useNavigate()
  const { data: runs = [] } = useQuery(runsQuery)
  const now = useNow(false)
  return (
    <Select
      aria-label="Run"
      className="w-64 max-w-full"
      onChange={(next) => {
        // Another run, on the same page: its attempts, its machines…
        if (typeof next === 'string') {
          void navigate({ to: '.', search: (previous) => ({ ...previous, run: next === 'latest' ? undefined : next }) })
        }
      }}
      value={picked ?? 'latest'}
    >
      <Select.Trigger>
        <Select.Value>
          <span className="font-mono text-sm">{id}</span>{' '}
          {picked === undefined && <span className="text-muted text-xs">dernier run</span>}
        </Select.Value>
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover className="min-w-[26rem] max-w-[calc(100vw-2rem)]">
        <ListBox>
          <ListBox.Item id="latest" textValue="dernier run">
            dernier run
            <ListBox.ItemIndicator />
          </ListBox.Item>
          {runsOfFeature(runs, feature).map((run) => (
            <ListBox.Item id={run.id} key={run.id} textValue={run.id}>
              <div className="flex w-full items-center justify-between gap-3 whitespace-nowrap pe-6">
                <span className="font-mono">{run.id}</span>
                <span className="flex items-center gap-2 text-muted text-xs">
                  {runStarterLabel(run, t)} · {day(run.startedAt)} ·{' '}
                  {duration({ from: run.startedAt, to: run.updatedAt }, now)} · {STATUS[run.status].label}
                  {run.resumes !== undefined && (
                    <Chip size="sm" variant="soft">
                      reprise
                    </Chip>
                  )}
                </span>
              </div>
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  )
}

const TABS = [
  { id: 'pipeline', label: 'Pipeline', to: '/features/$feature' },
  { id: 'attempts', label: 'Tentatives', to: '/features/$feature/attempts' },
  { id: 'machines', label: 'Machines', to: '/features/$feature/machines' },
] as const

function RunTabs() {
  const { feature } = Route.useParams()
  const { run, attempt } = Route.useSearch()
  // `/features/<feature>/<tab>`: the pipeline is the feature's index page.
  const page = useLocation({ select: (location) => location.pathname.split('/')[3] || 'pipeline' })
  const tab = TABS.find((t) => t.id === page)?.id ?? 'pipeline'
  return (
    <Tabs className="flex flex-1 flex-col" selectedKey={tab} variant="secondary">
      <Tabs.ListContainer className="border-separator border-b px-5">
        <Tabs.List aria-label="Vues du run" className="w-max min-w-0">
          {TABS.map(({ id, label, to }) => (
            <Tabs.Tab className="w-auto" href={{ to, params: { feature }, search: { run, attempt } }} id={id} key={id}>
              {label}
              <Tabs.Indicator />
            </Tabs.Tab>
          ))}
        </Tabs.List>
      </Tabs.ListContainer>
      <Tabs.Panel className="flex-1 p-5 lg:p-6" id={tab}>
        <Outlet />
      </Tabs.Panel>
    </Tabs>
  )
}

function RunDrawers() {
  const { attempt, decisions } = Route.useSearch()
  const { view } = useRun()
  // Without `from`, `.` is the page the viewer is on: closing a drawer keeps the tab.
  const navigate = useNavigate()
  const close = (drawer: 'attempt' | 'decisions') => () =>
    navigate({ to: '.', search: (previous) => ({ ...previous, [drawer]: undefined }), resetScroll: false })
  const select = (next: string) =>
    navigate({ to: '.', search: (previous) => ({ ...previous, attempt: next }), replace: true })
  const scopeTo = (scope: string | undefined) =>
    navigate({
      to: '.',
      search: (previous) => ({ ...previous, decisions: scope ?? true }),
      replace: true,
      resetScroll: false,
    })
  return (
    <>
      <AttemptDrawer onClose={close('attempt')} onSelect={select} attemptKey={attempt} />
      <DecisionsPanel
        asked={decisions}
        attempt={attempt}
        decisions={runDecisions(view)}
        onClose={close('decisions')}
        onScope={scopeTo}
      />
    </>
  )
}
