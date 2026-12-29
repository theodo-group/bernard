import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Waiting } from '@bernard/contracts/record/snapshot'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import type { RunActivity, Telemetry } from '@bernard/telemetry/telemetry'
import { serveViewer } from '#viewer/server/serve.ts'
import type { Actions, Launch } from '#viewer/shared/actions.ts'
import {
  type FeatureRow,
  factoryVersionOf,
  keptBy,
  listedInterventions,
  type Project,
  type ProjectFilters,
} from '#viewer/shared/project.ts'
import { PREPARING, startLiveRun } from './live-run.ts'

export const REFUSING_ACTIONS: Actions = {
  pipelines: { names: ['feature', 'maintenance'], defaultPipeline: 'feature', generated: ['maintenance'] },
  run: () => Promise.resolve({ refused: 'the screenshot viewer drives no run', why: 'refused' }),
  resume: () => Promise.resolve({ refused: 'the screenshot viewer drives no run', why: 'refused' }),
  stop: () => Promise.resolve({ refused: 'the screenshot viewer drives no run', why: 'idle' }),
  launches: () => [],
  dismiss: () => {},
  driven: async () => [],
}

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      probe.close(() => (address && typeof address === 'object' ? resolve(address.port) : reject(new Error('no port'))))
    })
  })
}

async function fixtureRun(telemetry: Telemetry, fixture: string): Promise<{ run: string; feature: string }> {
  const runs = await telemetry.runs()
  const resumed = (run: RunActivity) =>
    runs.some((other) => other.command === 'resume' && other.feature === run.feature && other.startedAt > run.startedAt)
  const latest = runs.find((run) => !resumed(run))
  if (latest === undefined) {
    throw new Error(`no run in ${fixture}`)
  }
  for (const { run } of runs) {
    if ((await telemetry.read(run, { kind: 'trace' })) === undefined) {
      throw new Error(`run ${run} has no trace in the fixture`)
    }
    if ((await telemetry.machines(run)) === undefined) {
      throw new Error(`run ${run} has no machines in the fixture`)
    }
    if (Object.keys(await telemetry.snapshots(run)).length === 0) {
      throw new Error(`run ${run} has no snapshots in the fixture`)
    }
  }
  return { run: latest.run, feature: latest.feature }
}

const LAST_ACTIVITY = new Date('2026-11-04T09:55:00Z')
const EARLIER_RUN = { run: '20261103-141000', lastActivity: new Date('2026-11-03T14:14:00Z') }

const sumOf = (rows: FeatureRow[], pick: (row: FeatureRow) => number | undefined): number | undefined => {
  const present = rows.flatMap((row) => pick(row) ?? [])
  return present.length === 0 ? undefined : present.reduce((a, b) => a + b, 0)
}

/** The fixture's `project/project.json`, read on each request, its features filtered and totalled; the step profiles stay as stored, the interventions by step and the first-pass rate stay as stored, the list, matrix, trend and factory figures follow the filters, and so do the token totals while the filters keep every feature. */
const trustedFixtureProject = (fixture: string, dated: (json: string) => string): Project =>
  JSON.parse(dated(readFileSync(join(fixture, 'project', 'project.json'), 'utf8')))

function narrowedInterventions(
  interventions: Project['interventions'],
  { features, steps }: { features: FeatureRow[]; steps: string[] | undefined },
): Project['interventions'] {
  const kept = new Set(features.map((row) => row.feature))
  const versions = new Set(features.map(({ factory }) => factoryVersionOf(factory)))
  const points = (list: Project['interventions']['trend']['week']) =>
    list.filter(
      (point) =>
        kept.has(point.feature) && (steps === undefined || (point.step !== undefined && steps.includes(point.step))),
    )
  return {
    ...interventions,
    list: listedInterventions(features).filter(
      ({ step }) => steps === undefined || (step !== undefined && steps.includes(step)),
    ),
    matrix: { ...interventions.matrix, rows: interventions.matrix.rows.filter((row) => kept.has(row.feature)) },
    trend: { week: points(interventions.trend.week), month: points(interventions.trend.month) },
    byFactory: interventions.byFactory.filter((figures) => versions.has(figures.version)),
  }
}

export function readFixtureProject(fixture: string, dated = (json: string) => json) {
  return async (filters: ProjectFilters): Promise<Project> => {
    const stored = trustedFixtureProject(fixture, dated)
    const features = stored.features.filter(keptBy(filters))
    const costUsd = sumOf(features, (row) => row.costUsd)
    const aiCredits = sumOf(features, (row) => row.aiCredits)
    const { inputTokens, outputTokens } = features.length === stored.features.length ? stored.totals : {}
    return {
      ...stored,
      features,
      interventions: narrowedInterventions(stored.interventions, { features, steps: filters.steps }),
      totals: {
        features: features.length,
        ticketsDone: sumOf(features, (row) => row.ticketsDone) ?? 0,
        ticketsTotal: sumOf(features, (row) => row.ticketsTotal) ?? 0,
        attempts: sumOf(features, (row) => row.attempts) ?? 0,
        timedAttempts:
          sumOf(
            features.filter(({ past }) => past === undefined),
            (row) => row.attempts,
          ) ?? 0,
        durationMs: sumOf(features, (row) => row.durationMs) ?? 0,
        ...(costUsd !== undefined && { costUsd }),
        ...(aiCredits !== undefined && { aiCredits }),
        ...(inputTokens !== undefined && { inputTokens }),
        ...(outputTokens !== undefined && { outputTokens }),
      },
    }
  }
}

export interface FixtureOptions {
  source: string
  dist: string
  actions?: Partial<Actions> | 'none'
  running?: boolean
  waits?: Record<string, Waiting>
  events?: object[]
  user?: string
  launches?: Launch[]
}

export async function serveFixture({
  source,
  dist,
  actions = {},
  running = false,
  waits,
  events,
  user,
  launches = [],
}: FixtureOptions) {
  if (!existsSync(join(dist, 'index.html'))) {
    throw new Error(`no viewer built in ${dist}: run \`pnpm --filter @bernard/viewer build\``)
  }
  if (!existsSync(source)) {
    throw new Error(`${source} is missing: the fixture is not there`)
  }
  const fixture = mkdtempSync(join(tmpdir(), 'bernard-fixture-'))
  cpSync(source, fixture, { recursive: true })
  try {
    const inner = jsonlTelemetry(fixture)
    let live = ''
    const updatedAt = (run: string) => {
      if (run === live) {
        return new Date().toISOString()
      }
      return (run === EARLIER_RUN.run ? EARLIER_RUN.lastActivity : LAST_ACTIVITY).toISOString()
    }
    const telemetry: Telemetry = {
      ...inner,
      runs: async () =>
        (await inner.runs()).map((activity) => ({
          ...activity,
          updatedAt: updatedAt(activity.run),
        })),
    }
    const { run, feature } = await fixtureRun(telemetry, fixture)
    live = await startLiveRun(inner, {
      ...(running && { pipelineFrom: run }),
      ...(waits !== undefined && { waits }),
      ...(events !== undefined && { events }),
    })
    const served = await serveViewer({
      telemetry,
      readProject: readFixtureProject(fixture),
      actions:
        actions === 'none'
          ? undefined
          : {
              ...REFUSING_ACTIONS,
              launches: () => launches,
              driven: async () => [
                {
                  feature: PREPARING.feature,
                  driver: { pid: PREPARING.pid, since: PREPARING.startedAt },
                  inbox: true,
                },
              ],
              ...actions,
            },
      dist,
      docs: join(dist, 'no-docs'),
      user,
      port: await freePort(),
      warn: (line) => process.stderr.write(`${line}\n`),
    })
    return {
      url: served.url,
      fixture,
      run,
      feature,
      close: () => {
        served.close()
        rmSync(fixture, { recursive: true, force: true })
      },
    }
  } catch (error) {
    rmSync(fixture, { recursive: true, force: true })
    throw error
  }
}
