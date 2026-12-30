import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ActorId, type TicketActorId } from '@bernard/contracts/actor-id'
import { FeatureName, TicketId } from '@bernard/contracts/ids'
import type { Waiting } from '@bernard/contracts/record/snapshot'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { stampLine } from '@bernard/telemetry/log-stamp'
import type { RunActivity, RunWriter, Telemetry } from '@bernard/telemetry/telemetry'
import { serveViewer } from '#viewer/server/serve.ts'
import type { Actions } from '#viewer/shared/actions.ts'
import {
  type FeatureRow,
  factoryVersionOf,
  keptBy,
  listedInterventions,
  type Project,
  type ProjectFilters,
} from '#viewer/shared/project.ts'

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
const PREPARING = { feature: FeatureName.parse('payroll-export'), pid: 2, startedAt: '2026-11-04T10:00:00.000Z' }

async function startLiveRun(
  telemetry: Telemetry,
  { pipelineFrom, waits = {} }: { pipelineFrom?: string; waits?: Record<string, Waiting> },
): Promise<string> {
  const writer = telemetry.start({ ...PREPARING, command: 'run' })
  const event = { at: PREPARING.startedAt, type: 'environment', where: '262-plan', action: 'wait', waited: 1.5 }
  writer.append({ kind: 'trace' }, JSON.stringify(event))
  if (pipelineFrom !== undefined) {
    const lines = (await telemetry.read(pipelineFrom, { kind: 'trace' })) ?? []
    const pipeline = lines.find((line) => line.includes('"run.pipeline"'))
    if (pipeline === undefined) {
      throw new Error(`run ${pipelineFrom} has no pipeline line in the fixture`)
    }
    writer.append({ kind: 'trace' }, pipeline)
    writePassedImplements(writer)
    writeLiveAttempt(writer)
  }
  for (const [actor, waiting] of Object.entries(waits)) {
    writer.snapshot(actor, { status: 'active', value: waiting.step, context: {}, waiting })
  }
  return writer.run
}

const PAST_IMPLEMENTS = 5
const PAST_DURATION_MS = 5 * 60_000
const LIVE_SINCE_MS = 25 * 60_000

const ticketActorId = (n: number) => ActorId.forTicket(PREPARING.feature, TicketId.parse(String(n).padStart(2, '0')))

const stepEvent = (type: 'step.start' | 'step.end', { actorId, at }: { actorId: TicketActorId; at: string }) => ({
  at,
  type,
  where: actorId.machineId,
  ...(type === 'step.start' ? { attemptId: `${actorId.machineId}/implement-1`, supervisor: 'none' } : {}),
  step: 'implement',
  ticket: actorId.ticket,
  attempt: 1,
  request: {
    ...actorId,
    branch: `ticket/${actorId.feature}-${actorId.ticket}`,
    baseBranch: `feat/${actorId.feature}`,
    step: 'implement',
    attempt: 1,
    prompt: { params: {} },
    subagents: [],
    handoff: 'implement',
  },
})

function writePassedImplements(writer: RunWriter) {
  const start = Date.parse(PREPARING.startedAt)
  for (let n = 1; n <= PAST_IMPLEMENTS; n += 1) {
    const actorId = ticketActorId(n)
    const at = start + n * 60_000
    writer.append(
      { kind: 'trace' },
      JSON.stringify(stepEvent('step.start', { actorId, at: new Date(at).toISOString() })),
    )
    writer.append(
      { kind: 'trace' },
      JSON.stringify({
        ...stepEvent('step.end', { actorId, at: new Date(at + PAST_DURATION_MS).toISOString() }),
        outcome: { result: 'passed', decisions: [] },
        usage: { durationMs: PAST_DURATION_MS },
      }),
    )
  }
}

function writeLiveAttempt(writer: RunWriter) {
  const actorId = ticketActorId(PAST_IMPLEMENTS + 1)
  const startedAt = new Date(Date.now() - LIVE_SINCE_MS)
  writer.append({ kind: 'trace' }, JSON.stringify(stepEvent('step.start', { actorId, at: startedAt.toISOString() })))
  const lines = [
    'I read the plan before touching the payroll model.',
    '→ Read#r0 src/payroll/export.ts',
    '←#r0 (80 lines)',
    '→ Bash#b1 pnpm test',
  ]
  const folder = join(writer.location, 'attempts', actorId.machineId)
  mkdirSync(folder, { recursive: true })
  const stamped = lines.map((line, minute) => stampLine(line, new Date(startedAt.getTime() + (minute + 1) * 60_000)))
  writeFileSync(join(folder, 'implement-1.log'), `${stamped.join('\n')}\n`)
}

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
  user?: string
}

export async function serveFixture({ source, dist, actions = {}, running = false, waits, user }: FixtureOptions) {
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
    live = await startLiveRun(inner, { ...(running && { pipelineFrom: run }), ...(waits !== undefined && { waits }) })
    const served = await serveViewer({
      telemetry,
      readProject: readFixtureProject(fixture),
      actions:
        actions === 'none'
          ? undefined
          : {
              ...REFUSING_ACTIONS,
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
