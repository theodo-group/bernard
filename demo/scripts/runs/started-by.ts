import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { jsonlTelemetry } from '../../../packages/telemetry/src/jsonl.ts'
import { featureSummaries } from '../../../packages/telemetry/src/runs/features.ts'
import { createRunList } from '../../../packages/telemetry/src/runs/run-list.ts'
import { aPipeline } from '../../../packages/testing/src/feature.ts'
import { startersOf } from '../../../packages/viewer/src/feature-filter.ts'

const COPY = '-started-by'

const ok = (what: string, holds: boolean) => {
  console.log(`${holds ? 'ok  ' : 'FAIL'} ${what}`)
  if (!holds) {
    throw new Error(`not shown: ${what}`)
  }
}
const identityOf = (dir: string) => JSON.parse(readFileSync(join(dir, 'run.json'), 'utf8'))

const replayed = (runs: string) =>
  existsSync(runs)
    ? readdirSync(runs)
        .filter((run) => !run.endsWith(COPY) && existsSync(join(runs, run, 'run.json')))
        .filter((run) => identityOf(join(runs, run)).command !== 'block')
        .sort()
        .at(-1)
    : undefined

const given = process.argv[2] ?? join(import.meta.dirname, '..', '..', 'runs')
const found = replayed(given)
const runs = found === undefined ? mkdtempSync(join(tmpdir(), 'started-by-')) : given
let first = found
try {
  if (first === undefined) {
    console.log(`==> no replayed run in ${given}: both runs go in ${runs}`)
    first = '20261119-100000'
    mkdirSync(join(runs, first))
    const startedAt = '2026-11-19T10:00:00.000Z'
    writeFileSync(
      join(runs, first, 'run.json'),
      JSON.stringify({ feature: 'expense-reports', command: 'run', pid: 1, startedAt, startedBy: 'Alice' }),
    )
    writeFileSync(
      join(runs, first, 'events.jsonl'),
      [
        { at: startedAt, type: 'run.pipeline', pipelineName: 'feature', pipeline: aPipeline() },
        { at: startedAt, type: 'run.end', status: 'done', waiting: [], done: [] },
      ]
        .map((event) => `${JSON.stringify(event)}\n`)
        .join(''),
    )
  }
  const identity = identityOf(join(runs, first))
  const starter: string | undefined = identity.startedBy
  ok(
    `the run ${first} says who started it: ${starter ?? 'nobody, a run of an older Bernard: replay again'}`,
    starter !== undefined,
  )

  const other = starter === 'Camille' ? 'Dominique' : 'Camille'
  const second = `${first}${COPY}`
  console.log(`==> ${second}: a copy of ${first}, started by ${other} a minute later`)
  rmSync(join(runs, second), { recursive: true, force: true })
  cpSync(join(runs, first), join(runs, second), { recursive: true })
  const startedAt = new Date(Date.parse(identity.startedAt) + 60_000).toISOString()
  writeFileSync(join(runs, second, 'run.json'), JSON.stringify({ ...identity, startedAt, startedBy: other }))

  console.log(`==> ${runs}, read as the viewer reads it`)
  const features = featureSummaries(await createRunList(jsonlTelemetry(runs)).runs())
  const names = features.find((feature) => feature.feature === identity.feature)?.startedBy ?? []
  ok(
    `the home page shows ${identity.feature} run by ${names.join(', ')}, first first`,
    names.includes(starter ?? '') && names.indexOf(starter ?? '') < names.indexOf(other),
  )
  const options = startersOf(features)
  ok(`the Started by select offers ${options.join(', ')}`, options.includes(starter ?? '') && options.includes(other))
} finally {
  if (found === undefined) {
    rmSync(runs, { recursive: true, force: true })
  }
}
