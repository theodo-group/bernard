import { featureSummaries } from '@bernard/telemetry/runs/features'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useRef } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { varied } from '#viewer/dev/variations.tsx'
import type { FeatureRow } from '#viewer/shared/project.ts'
import { factoryQuery, projectQuery, runsQuery } from '#viewer/src/api.ts'
import { Bernard } from '#viewer/src/components/bernard.tsx'
import { RecentFeatures, RunningSection } from '#viewer/src/components/home/home.tsx'
import { HomeFilter, NoMatch } from '#viewer/src/components/home/home-filter.tsx'
import { NewRunCard } from '#viewer/src/components/home/new-run-card.tsx'
import { type OldFeature, OldFeatures } from '#viewer/src/components/home/old-features.tsx'
import { InlineCode } from '#viewer/src/components/inline-code.tsx'
import { type FeatureFilter, homeFeatures, startersOf } from '#viewer/src/feature-filter.ts'
import { useLaunches } from '#viewer/src/run/launch.tsx'

type HomeSearch = Pick<FeatureFilter, 'mine' | 'by'>

/** The project's home: the runs under way and their actors, then the latest features, one row each, then the ones whose pipeline today's Bernard cannot resume. Empty until `bernard run` writes one. */
export const Route = createFileRoute('/')({
  validateSearch: (search: Record<string, unknown>): HomeSearch => ({
    mine: search.mine === true ? true : undefined,
    by: typeof search.by === 'string' && search.by !== '' ? search.by : undefined,
  }),
  loader: ({ context }) =>
    Promise.all([context.queryClient.ensureQueryData(runsQuery), context.queryClient.ensureQueryData(factoryQuery)]),
  component: Home,
})

const NewRun = varied('nouveau-run', NewRunCard)

function Home() {
  const { data: runs = [] } = useQuery({ ...runsQuery, refetchInterval: 3_000 })
  const { launches } = useLaunches()
  const features = featureSummaries(runs)
  const { mine, by } = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const { data: factory } = useQuery(factoryQuery)
  const user = factory?.user
  const { live, recent } = homeFeatures(features, { mine, by, user })
  const filtering = mine !== undefined || by !== undefined
  const reading = useRef(crypto.randomUUID())
  const { data: project } = useQuery(projectQuery({}, () => reading.current))
  const old = oldFeatures(project?.features ?? [], new Set(features.map(({ feature }) => feature)))
  return (
    <main className="flex flex-1 flex-col gap-8 p-5 lg:p-6">
      <NewRun />
      {runs.length === 0 && launches.length === 0 ? (
        old.length === 0 && <NoRuns />
      ) : (
        <>
          <HomeFilter
            by={by}
            mine={mine}
            onChange={(next) => void navigate({ search: next })}
            starters={startersOf(features)}
            user={user}
          />
          {filtering && runs.length > 0 && launches.length === 0 && live.length === 0 && recent.length === 0 ? (
            <NoMatch />
          ) : (
            <>
              <RunningSection features={live} launches={launches} />
              <RecentFeatures features={recent} />
            </>
          )}
        </>
      )}
      {old.length > 0 && <OldFeatures features={old} />}
    </main>
  )
}

function oldFeatures(rows: FeatureRow[], withRuns: Set<string>): OldFeature[] {
  return rows.flatMap((row) =>
    row.past === undefined || withRuns.has(row.feature) ? [] : [{ ...row, past: row.past }],
  )
}

function NoRuns() {
  const { t } = useTranslation()
  return (
    <div className="grid flex-1 place-items-center p-8 text-center">
      <div className="rise flex max-w-md flex-col items-center gap-3">
        <Bernard className="m-4 size-44" mood="impatient" />
        <h2 className="font-semibold text-xl tracking-tight">{t('home.noRuns.title')}</h2>
        <p className="text-muted text-sm leading-relaxed">
          <Trans components={{ code: <InlineCode /> }} i18nKey="home.noRuns.body" />
        </p>
      </div>
    </div>
  )
}
