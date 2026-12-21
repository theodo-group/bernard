import { featureSummaries } from '@bernard/telemetry/runs/features'
import { isLive } from '@bernard/telemetry/runs/summary'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useRef } from 'react'
import { varied } from '../../dev/variations.tsx'
import type { FeatureRow } from '../../shared/project.ts'
import { projectQuery, runsQuery } from '../api.ts'
import { Bernard } from '../components/bernard.tsx'
import { RecentFeatures, RunningSection } from '../components/home.tsx'
import { NewRunCard } from '../components/new-run-card.tsx'
import { type OldFeature, OldFeatures } from '../components/old-features.tsx'
import { useLaunches } from '../run/launch.tsx'

/** The project's home: the runs under way and their actors, then the latest features, one row each, then the ones whose pipeline today's Bernard cannot resume. Empty until `bernard run` writes one. */
export const Route = createFileRoute('/')({
  loader: ({ context }) => context.queryClient.ensureQueryData(runsQuery),
  component: Home,
})

const NewRun = varied('nouveau-run', NewRunCard)

function Home() {
  const { data: runs = [] } = useQuery({ ...runsQuery, refetchInterval: 3_000 })
  const { launches } = useLaunches()
  const features = featureSummaries(runs)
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
          <RunningSection features={features.filter((feature) => isLive(feature.latest.status))} launches={launches} />
          <RecentFeatures features={features.filter((feature) => !isLive(feature.latest.status)).slice(0, 10)} />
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
  return (
    <div className="grid flex-1 place-items-center p-8 text-center">
      <div className="rise flex max-w-md flex-col items-center gap-3">
        <Bernard className="m-4 size-44" mood="impatient" />
        <h2 className="font-semibold text-xl tracking-tight">Aucun run pour l’instant</h2>
        <p className="text-muted text-sm leading-relaxed">
          Le viewer suit les runs du projet, lus dans sa télémétrie. Lance un run ci-dessus, ou <code>bernard run</code>{' '}
          : il apparaît ici dès qu’il démarre.
        </p>
      </div>
    </div>
  )
}
