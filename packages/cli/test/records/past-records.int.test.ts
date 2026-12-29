import { PAST_PIPELINES } from '@bernard/testing/past-pipelines'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadConfig } from '#cli/config.ts'
import { digest } from '#cli/optimise/digest.ts'
import { projectPage } from '#cli/project-page/project-page.ts'
import { featureLines, featureStatuses, pastLines } from '#cli/status.ts'
import { testEnv } from '#cli-test/helpers/machine/test-env.ts'
import { branchRecordReads } from '#cli-test/helpers/records/branch-records.ts'
import { mergedProject, reviewed } from '#cli-test/helpers/records/merged-records.ts'
import { pastProject } from '#cli-test/helpers/records/past-records.ts'
import { bernardCli } from '#cli-test/helpers/runs/bernard-cli.ts'

const FEATURES = Object.keys(PAST_PIPELINES)

describe('the records branch of a project that ran v0.1.0 to v0.1.4', () => {
  let scratch: Awaited<ReturnType<typeof pastProject>>
  beforeAll(async () => {
    scratch = await pastProject(PAST_PIPELINES)
  }, 60_000)
  afterAll(() => scratch.remove())

  const options = () => ({ cwd: scratch.cwd, createRecordReads: branchRecordReads, env: {} })

  it('gives the digest the causes of every feature, and no step profile', async () => {
    const { features, skipped, causes, steps, profiled } = await digest(options())

    expect(features).toEqual(FEATURES)
    expect(skipped).toEqual([])
    expect(causes.map(({ key, count }) => ({ key, count }))).toEqual([
      { key: 'failure:validate:checks-red', count: FEATURES.length },
    ])
    expect([steps, profiled]).toEqual([[], []])
  }, 60_000)

  it('lists every feature in the status as done', async () => {
    const { past, unreadable } = await featureStatuses({ ...options(), limit: 10 })

    expect(unreadable).toEqual([])
    expect(past.map(({ feature }) => feature).toSorted()).toEqual(FEATURES)
    expect(pastLines(past)).toEqual(FEATURES.map(() => expect.stringContaining('  DONE  ')))
  }, 60_000)

  it('gives the project page a done row per feature, its attempts in the totals without time', async () => {
    const config = await loadConfig(`${scratch.cwd}/.factory`)
    const project = await projectPage(config, options())({}, 'one')

    expect(project.skipped).toEqual([])
    expect(project.features.map(({ feature }) => feature).toSorted()).toEqual(FEATURES)
    expect(project.features).toEqual(
      FEATURES.map(() =>
        expect.objectContaining({ state: 'done', ticketsDone: 1, past: { slug: 'invoice-export', upstreamSteps: 2 } }),
      ),
    )
    expect(project.totals).toMatchObject({ attempts: 8 * FEATURES.length, timedAttempts: 0 })
  }, 60_000)

  it('prints the status of one of them, and exits 0', async () => {
    const { bernard } = bernardCli(scratch.cwd, testEnv())

    const { status, stdout } = await bernard(['status', 'v0.1.3'])

    expect(stdout).toMatch(/^v0\.1\.3 {2}DONE/)
    expect(status).toBe(0)
  }, 60_000)
})

describe('the records of a ticket the team merged at its gate', () => {
  let scratch: Awaited<ReturnType<typeof mergedProject>>
  // WARNING: building the records spawns dozens of git processes, too slow for the default timeout when the suite runs in parallel.
  beforeAll(async () => {
    scratch = await mergedProject({ merged: { script: { pipeline: reviewed, changes: 'Rename it.' } } })
  }, 60_000)
  afterAll(() => scratch.remove())

  it('replay its merge event, and list the feature as done', async () => {
    const { statuses, unreadable } = await featureStatuses({
      cwd: scratch.cwd,
      createRecordReads: branchRecordReads,
      env: {},
      limit: 10,
    })

    expect(unreadable).toEqual([])
    expect(featureLines(statuses).map((line) => line.split(/ {2,}/).slice(0, 2))).toEqual([['merged', 'DONE']])
  }, 60_000)

  it('print the status of the feature, and exit 0', async () => {
    const { bernard } = bernardCli(scratch.cwd, testEnv())

    const { status, stdout } = await bernard(['status', 'merged'])

    expect(stdout.split('\n').slice(2, 4)).toEqual(['  upstream   DONE', '  ticket 01  DONE'])
    expect(status).toBe(0)
  }, 60_000)
})
