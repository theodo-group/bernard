import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { view } from '#cli/viewer/view.ts'
import { testEnv } from '#cli-test/helpers/machine/test-env.ts'
import type { ScratchProject } from '#cli-test/helpers/projects/scratch-project.ts'
import { branchRecordReads, branchRecords } from '#cli-test/helpers/records/branch-records.ts'
import { failed, mergedProject, parking, plain, reviewed } from '#cli-test/helpers/records/merged-records.ts'
import { createJsonlTelemetry } from '#cli-test/helpers/records/telemetry.ts'
import { bernardCli } from '#cli-test/helpers/runs/bernard-cli.ts'

const ENV = testEnv()

const SUMMARY_HEADER = 'first_pass_rate,tickets_clean,tickets_delivered'

async function freePort(): Promise<number> {
  const free = createServer()
  await new Promise<void>((resolve) => free.listen(0, '127.0.0.1', resolve))
  const address = free.address()
  await new Promise((resolve) => free.close(resolve))
  return typeof address === 'object' && address !== null ? address.port : 0
}

describe.concurrent('bernard interventions export', () => {
  let scratch: ScratchProject
  const exported = (args: string[]) => bernardCli(scratch.cwd, ENV).bernard(['interventions', 'export', ...args])

  // WARNING: building the records spawns dozens of git processes, too slow for the default timeout when the suite runs in parallel.
  beforeAll(async () => {
    scratch = await mergedProject({
      reviewed: {
        script: {
          pipeline: reviewed,
          at: '2026-11-03T10:00:00.000Z',
          changes: 'Split the feature.',
          trackerKey: 'DATA-14',
          input: '# Export the invoices\n\nAs an accountant, I export the month.',
          sessions: { '01:implement': [{ usage: { durationMs: 4000, costUsd: 0.83, inputTokens: 1234 } }] },
        },
      },
      retried: {
        script: {
          pipeline: parking,
          at: '2026-11-04T10:00:00.000Z',
          retryAfter: 3,
          steps: { '01:implement': [failed('checks-red'), failed('checks-red'), failed('checks-red')] },
          input: '# Not an issue\n\nA brief typed by hand.',
        },
      },
      clean: {
        script: { pipeline: plain, at: '2026-11-12T10:00:00.000Z', trackerKey: 'DATA-15', input: '#Pay the staff' },
      },
    })
  }, 120_000)

  afterAll(() => scratch.remove())

  it('prints the CSV of the interventions per month, use case and step on stdout, then the first-pass rate', async () => {
    const { status, stdout, output } = await exported([])
    expect(status, output).toBe(0)
    expect(stdout).toBe(
      [
        'period,tracker_key,title,step,interventions',
        '2026-11,,retried,implement,1',
        '2026-11,DATA-14,Export the invoices,review,1',
        '',
        SUMMARY_HEADER,
        '33%,1,3',
        '',
      ].join('\n'),
    )
  })

  it('narrows the export to the features started within the period', async () => {
    const { stdout } = await exported(['--from', '2026-11-04', '--to', '2026-11-30'])
    expect(stdout).toBe(
      [
        'period,tracker_key,title,step,interventions',
        '2026-11,,retried,implement,1',
        '',
        SUMMARY_HEADER,
        '50%,1,2',
        '',
      ].join('\n'),
    )
  })

  it('narrows the export to the features named, by tracker key or slug, and to the steps named', async () => {
    const { stdout } = await exported(['--feature', 'DATA-14', '--feature', 'clean', '--step', 'review'])
    expect(stdout).toBe(
      [
        'period,tracker_key,title,step,interventions',
        '2026-11,DATA-14,Export the invoices,review,1',
        '',
        SUMMARY_HEADER,
        '50%,1,2',
        '',
      ].join('\n'),
    )
  })

  it('buckets the rows by ISO week with --by week', async () => {
    const { stdout } = await exported(['--by', 'week'])
    expect(stdout.split('\n').slice(1, 3)).toEqual([
      '2026-W45,,retried,implement,1',
      '2026-W45,DATA-14,Export the invoices,review,1',
    ])
  })

  it('prints one static HTML page with --format html', async () => {
    const { status, stdout } = await exported(['--format', 'html'])
    expect(status).toBe(0)
    expect(stdout).toContain(
      '<p class="headline"><strong>33%</strong> of tickets delivered with no one stepping in <span>(1 of 3)</span></p>',
    )
    expect(stdout).toContain('<tr><th>DATA-14 Export the invoices</th><td class="zero">0</td><td>1</td>')
    expect(stdout).not.toContain('<script')
  })

  it('holds none of the usage, feedback, input or cost the records carry', async () => {
    for (const format of ['csv', 'html']) {
      const { stdout } = await exported(['--format', format])
      for (const content of [
        'usage',
        'feedback',
        'answers',
        'reason',
        'Split the feature',
        'As an accountant',
        '0.83',
        '1234',
      ]) {
        expect(stdout).not.toContain(content)
      }
    }
  })

  it('writes the export to the file --output names, and prints only where', async () => {
    const file = join(scratch.root, 'interventions.html')
    const { status, stdout } = await exported(['--format', 'html', '--output', file])
    expect(status).toBe(0)
    expect(stdout).toBe(`✓ ${file} written\n`)
    expect(readFileSync(file, 'utf8')).toBe((await exported(['--format', 'html'])).stdout)
  })

  it.each([
    [['--format', 'pdf'], 'bernard interventions export --format is one of csv, html: pdf'],
    [['--by', 'year'], 'bernard interventions export --by is one of week, month: year'],
    [['--from', 'November'], 'bernard interventions export --from is a day, YYYY-MM-DD: November'],
    [['--to', '2026-11'], 'bernard interventions export --to is a day, YYYY-MM-DD: 2026-11'],
  ])('refuses %j as a usage error', async (args, refusal) => {
    const { status, stdout, stderr } = await exported(args)
    expect(status).toBe(2)
    expect(stdout).toBe('')
    expect(stderr).toContain(`✗ ${refusal}`)
  })

  it('answers the same bytes on the viewer’s export routes as the command, for the same filters', async (context) => {
    const built = join(scratch.root, 'built')
    for (const dir of ['viewer', 'docs']) {
      mkdirSync(join(built, dir), { recursive: true })
      writeFileSync(join(built, dir, 'index.html'), '<html></html>')
    }
    const served = await view({
      cwd: scratch.cwd,
      port: await freePort(),
      dist: join(built, 'viewer'),
      viewerBuild: { from: 'package' },
      docs: join(built, 'docs'),
      env: { ...ENV, HOME: scratch.root },
      adapterEnvs: [],
      createRunner: () => {
        throw new Error('the viewer starts no runner of its own')
      },
      createRecords: branchRecords,
      createRecordReads: branchRecordReads,
      createTelemetry: createJsonlTelemetry,
      createTracker: async () => undefined,
      findStranded: async () => [],
      checkRunner: async () => {},
      mirrorRuns: () => undefined,
      findRunArchive: () => undefined,
      createRunHost: async () => {
        throw new Error('the export drives no run')
      },
      prompt: undefined,
      log: () => {},
      warn: () => {},
      bernard: ['unused'],
      isRefusal: (error): error is Error => error instanceof Error,
    })
    context.onTestFinished(served.close)
    const download = async (query: string) => (await fetch(`${served.url}/api/project/interventions.${query}`)).text()

    expect(await download('csv?reading=one&from=2026-11-04')).toBe((await exported(['--from', '2026-11-04'])).stdout)
    expect(await download('html?reading=one&feature=DATA-14&feature=clean&by=week')).toBe(
      (await exported(['--format', 'html', '--feature', 'DATA-14', '--feature', 'clean', '--by', 'week'])).stdout,
    )
  })
})
