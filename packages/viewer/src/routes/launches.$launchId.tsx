import { Button, Card } from '@heroui/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate, useRouter } from '@tanstack/react-router'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { activeLaunch, type Launch, type LaunchState } from '#viewer/shared/actions.ts'
import { launchesQuery } from '#viewer/src/api.ts'
import { Bernard } from '#viewer/src/components/bernard.tsx'
import { BootLog, BootSteps, FailureAlert, LaunchChip, RefusalAlert } from '#viewer/src/components/home/launch.tsx'
import { Stat } from '#viewer/src/components/stat.tsx'
import { NONE, orNone, useFormat, useNow } from '#viewer/src/format.ts'
import { type Refused, useLaunches } from '#viewer/src/run/launch.tsx'

export const Route = createFileRoute('/launches/$launchId')({
  component: LaunchPage,
})

function notSpawnedKey(state: LaunchState) {
  if (state === 'queued') {
    return 'launch.page.log.queued'
  }
  return state === 'checking' || state === 'hosting' ? 'launch.page.log.checking' : undefined
}

function LaunchPage() {
  const { t } = useTranslation()
  const { day, duration } = useFormat()
  const { launchId } = Route.useParams()
  const { launchOf } = useLaunches()
  const { isPending } = useQuery(launchesQuery)
  const { launch, refused } = launchOf(launchId)
  const navigate = useNavigate()
  const client = useQueryClient()
  const now = useNow(launch !== undefined && activeLaunch(launch) && refused === undefined)

  const run = launch?.state === 'started' ? launch.run : undefined
  const feature = launch?.feature
  useEffect(() => {
    if (run !== undefined && feature !== undefined) {
      void client
        .invalidateQueries({ queryKey: ['runs'] })
        .then(() => navigate({ to: '/features/$feature', params: { feature }, replace: true }))
    }
  }, [run, feature, client, navigate])

  if (launch === undefined) {
    return isPending ? null : <Gone />
  }
  const end = launch.at.started ?? launch.at.failed
  const status = t(launchStatus(launch.state, refused))
  const notSpawned = notSpawnedKey(launch.state)
  return (
    <>
      <div className="flex flex-wrap items-end gap-x-8 gap-y-4 border-separator border-b px-5 pt-5 pb-4">
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-semibold text-2xl tracking-tight">{launch.feature}</h2>
            <LaunchChip launch={launch} refused={refused} />
          </div>
          <p className="text-muted text-sm">
            {launch.command === 'run'
              ? t('launch.page.summary.run', { status })
              : t('launch.page.summary.resume', { status })}
          </p>
        </div>
        <dl className="ms-auto flex flex-wrap items-stretch gap-y-3 [&>div]:px-5 [&>div:first-child]:ps-0 sm:divide-x sm:divide-separator">
          <Stat label={t('launch.page.stats.asked')}>{day(launch.at.checking)}</Stat>
          <Stat label={t('launch.page.stats.duration')}>
            {orNone(duration({ from: launch.at.checking, to: end }, now))}
          </Stat>
          <Stat label={t('launch.page.stats.process')}>{launch.pid ?? NONE}</Stat>
        </dl>
      </div>
      <main className="grid flex-1 items-start gap-4 p-5 lg:grid-cols-[26rem_minmax(0,1fr)] lg:p-6">
        <div className="flex flex-col gap-4">
          {(launch.state === 'failed' || refused !== undefined) && <NotStarted launch={launch} refused={refused} />}
          <Card>
            <Card.Header>
              <Card.Title>{t('launch.page.boot.title')}</Card.Title>
            </Card.Header>
            <Card.Content>
              <BootSteps launch={launch} refused={refused} />
            </Card.Content>
          </Card>
        </div>
        <Card>
          <Card.Header>
            <Card.Title>progress.log</Card.Title>
            <Card.Description>{t('launch.page.log.description')}</Card.Description>
          </Card.Header>
          <Card.Content>
            {notSpawned === undefined ? (
              <BootLog lines={launch.log} />
            ) : (
              <p className="text-muted text-sm">{t(notSpawned)}</p>
            )}
          </Card.Content>
        </Card>
      </main>
    </>
  )
}

function NotStarted({ launch, refused }: { launch: Launch; refused: Refused | undefined }) {
  const { t } = useTranslation()
  return (
    <>
      {refused === undefined ? <FailureAlert code={launch.code} /> : <RefusalAlert refused={refused} />}
      <div className="flex items-center justify-center gap-4">
        <Bernard className="size-32 shrink-0" mood={refused === undefined ? 'crying' : 'shocked'} />
        <div className="flex max-w-56 flex-col gap-3 text-sm">
          <p>{t('launch.page.relaunch')}</p>
          <LaunchButtons launch={launch} refused={refused} />
        </div>
      </div>
    </>
  )
}

function launchStatus(state: LaunchState, refused: Refused | undefined) {
  if (refused !== undefined) {
    return state === 'failed' ? 'launch.page.status.refusedFailed' : 'launch.page.status.refused'
  }
  if (state === 'queued') {
    return 'launch.page.status.queued'
  }
  return state === 'failed' ? 'launch.page.status.failed' : 'launch.page.status.waiting'
}

function LaunchButtons({ launch, refused }: { launch: Launch; refused: Refused | undefined }) {
  const navigate = useNavigate()
  const router = useRouter()
  const { dismiss } = useLaunches()
  const { t } = useTranslation()
  return (
    <>
      {refused !== undefined && (
        <Button className="self-start" onPress={() => router.history.back()} variant="secondary">
          {t('launch.page.back')}
        </Button>
      )}
      {launch.state === 'failed' && (
        <Button
          className="self-start"
          onPress={() => dismiss(launch.id).then(() => navigate({ to: '/' }))}
          variant="danger-soft"
        >
          {t('launch.page.dismiss')}
        </Button>
      )}
    </>
  )
}

function Gone() {
  const { t } = useTranslation()
  return (
    <main className="grid flex-1 place-items-center p-8 text-center">
      <div className="flex max-w-md flex-col items-center gap-3">
        <Bernard className="m-4 size-44" mood="dizzy" />
        <h2 className="font-semibold text-xl tracking-tight">{t('launch.gone.title')}</h2>
        <p className="text-muted text-sm">{t('launch.gone.description')}</p>
        <Link className="text-accent text-sm hover:underline" to="/">
          {t('errors.home')}
        </Link>
      </div>
    </main>
  )
}
