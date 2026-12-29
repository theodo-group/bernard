import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import { PipelineSchema } from '@bernard/contracts/pipeline/pipeline'
import { aLinearUpstream } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { beforeAll, describe, expect, it } from 'vitest'
import { pickResumable } from '#cli/commands/feature-picks.ts'
import type { CreateRecordReads } from '#cli/records/port.ts'
import { NoRecordError, RecordError } from '#cli/records/records.ts'
import {
  drivenFeatures,
  featureDetail,
  featureLines,
  featureStatus,
  featureStatuses,
  pastLines,
  recordedStatus,
  recordlessLines,
  unreadableLines,
} from '#cli/status.ts'
import { git } from '#cli-test/helpers/machine/git.ts'
import { bin } from '#cli-test/helpers/projects/bin-fixtures.ts'
import { project } from '#cli-test/helpers/projects/status-project.ts'
import { branchRecordReads } from '#cli-test/helpers/records/branch-records.ts'
import { commitRecordsOnRemote } from '#cli-test/helpers/records/records-on-remote.ts'

function holdLock(cwd: string, feature: string) {
  const locks = join(cwd, 'tmp/factory/locks')
  mkdirSync(locks, { recursive: true })
  writeFileSync(join(locks, `${feature}.lock`), JSON.stringify({ pid: process.pid, since: new Date().toISOString() }))
}

describe.concurrent('the status of a feature', () => {
  let cwd: string
  // WARNING: building the records spawns dozens of git processes, too slow for the default timeout when the suite runs in parallel.
  beforeAll(async () => {
    cwd = await project({
      invoices: '2026-10-20T10:00:00.000Z',
      customers: '2026-10-25T10:00:00.000Z',
      archive: '2026-10-01T10:00:00.000Z',
    })
  }, 30_000)

  it('lists the most recently active features first, at most as many as asked', async () => {
    const { statuses } = await featureStatuses({ cwd, limit: 2, createRecordReads: branchRecordReads, env: {} })
    expect(statuses.map(({ view }) => view.feature)).toEqual(['customers', 'invoices'])
    expect(featureLines(statuses).map((line) => line.split(/ {2,}/).slice(0, 2))).toEqual([
      ['customers', '1/2 done, in progress'],
      ['invoices', '1/2 done, in progress'],
    ])
  })

  it('marks a feature a live process drives as running, with the command that follows it', async () => {
    const cwd = await project({ invoices: '2026-10-20T10:00:00.000Z' })
    holdLock(cwd, 'invoices')

    const lines = featureLines(
      (await featureStatuses({ cwd, limit: 3, createRecordReads: branchRecordReads, env: {} })).statuses,
    )
    expect(lines.filter((line) => line.endsWith(`running, process ${process.pid}`))).toEqual([
      expect.stringMatching(/^invoices /),
    ])
    const detail = featureDetail(
      await featureStatus({ cwd, feature: id.FEATURE, createRecordReads: branchRecordReads, env: {} }),
      ['--cwd', 'app'],
    )
    expect(detail[0]).toMatch(
      new RegExp(
        `^feature invoices · last activity .+ · running, process ${process.pid} since .+: \`bernard attach invoices --cwd app\` follows it$`,
      ),
    )
    expect(detail.at(-1)).toBe('  ticket 02  implement #1 in progress')
  })

  it('lists a feature a live process drives before its record reaches the remote, and none whose process is gone', async () => {
    const cwd = await project({})
    holdLock(cwd, 'payroll')
    writeFileSync(
      join(cwd, 'tmp/factory/locks/stale.lock'),
      JSON.stringify({ pid: spawnSync('true').pid, since: '2026-11-10T09:00:00.000Z' }),
    )

    expect(recordlessLines(await drivenFeatures(cwd))).toEqual([
      `payroll  no record on the remote yet  running, process ${process.pid}`,
    ])
  })

  it('shows where each ticket of a feature stands', async () => {
    const detail = featureDetail(
      await featureStatus({ cwd, feature: id.FEATURE, createRecordReads: branchRecordReads, env: {} }),
      ['--cwd', 'app'],
    )
    expect(detail.slice(2)).toEqual([
      '  upstream   DONE',
      '  ticket 01  DONE',
      '  ticket 02  implement #1 left by a stopped run, no result recorded',
      '',
      'A step without a result is running, or its run stopped: `bernard resume invoices --cwd app` carries a stopped run on.',
    ])
  })

  it('shows a step its retry started as left by a stopped run, when the record holds no result after the retry', async () => {
    const cwd = await project({ invoices: '2026-10-20T10:00:00.000Z' })
    const log = 'docs/features/invoices/.pipeline/01/log.jsonl'
    const at = '2026-10-21T10:00:00.000Z'
    const blocked = JSON.stringify({
      at,
      kind: 'result',
      step: 'implement',
      attempt: 1,
      outcome: { result: 'blocked', decisions: [], error: 'git timed out' },
    })
    const retry = JSON.stringify({ at, kind: 'event', event: { type: 'retry' } })
    commitRecordsOnRemote(cwd, {
      files: { [log]: `${blocked}\n${retry}\n` },
      message: 'the record of ticket 01, rewritten',
    })

    expect(
      featureDetail(
        await featureStatus({ cwd, feature: id.FEATURE, createRecordReads: branchRecordReads, env: {} }),
        [],
      ).slice(2, 5),
    ).toEqual([
      '  upstream   DONE',
      '  ticket 01  implement #2 left by a stopped run after its retry, no result recorded',
      '  ticket 02  not started, after 01',
    ])
  })

  it('reads the records alone: no code branch of the feature holds them, and none is needed', async () => {
    const cwd = await project({ invoices: '2026-10-20T10:00:00.000Z' })

    expect(git(cwd, 'branch', '-a', '--list', '*invoices*')).toBe('')
    expect(
      (await featureStatuses({ cwd, limit: 5, createRecordReads: branchRecordReads, env: {} })).statuses.map(
        ({ view }) => view.feature,
      ),
    ).toEqual(['invoices'])
  })

  it('lists as done a feature a run recorded with open questions, and their answers', async () => {
    const cwd = await project({ invoices: '2026-10-20T10:00:00.000Z' })
    const at = '2026-10-26T10:00:00.000Z'
    const { decisions: _, ...pipeline } = PipelineSchema.parse({
      upstream: aLinearUpstream('plan'),
      downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } },
      delivery: {
        graphs: {
          ticket: {
            start: 'implement',
            steps: {
              implement: { prompt: 'implement', onPass: 'report' },
              report: { prompt: 'report', onPass: 'DONE' },
            },
          },
        },
      },
    })
    const asked = [{ id: 'currency', question: 'Which currency?' }]
    const result = (
      step: string,
      { attempt = 1, ...outcome }: { attempt?: number; [field: string]: unknown } = {},
    ) => ({
      at,
      kind: 'result',
      step,
      attempt,
      outcome: { result: 'passed', openQuestions: [], ...outcome },
    })
    const log = (lines: object[]) => lines.map((line) => `${JSON.stringify(line)}\n`).join('')
    commitRecordsOnRemote(cwd, {
      files: {
        'docs/features/payroll/.pipeline/feature/log.jsonl': log([
          { at, kind: 'start', name: 'main', pipeline: { ...pipeline, openQuestions: 'block' } },
          result('plan', { slug: 'payroll', openQuestions: asked }),
          { at, kind: 'decision', decision: { step: 'plan', kind: 'open-questions', detail: 'Which currency?' } },
          result('tickets', { tickets: [{ id: '01', dependsOn: [] }] }),
          result('report'),
        ]),
        'docs/features/payroll/.pipeline/01/log.jsonl': log([
          result('implement', { openQuestions: asked }),
          { at, kind: 'event', event: { type: 'questions.answered', answers: { currency: 'EUR' }, step: 'implement' } },
          result('implement', { attempt: 2 }),
          result('report'),
        ]),
      },
      message: 'the record of a run that asked open questions',
    })

    const { statuses, past, unreadable } = await featureStatuses({
      cwd,
      limit: 5,
      createRecordReads: branchRecordReads,
      env: {},
    })

    expect(unreadable).toEqual([])
    expect(statuses.map(({ view }) => view.feature)).toEqual(['invoices'])
    expect(pastLines(past)).toEqual([expect.stringMatching(/^payroll {2}DONE/)])
  })

  it('lists apart, with why, a feature whose record does not parse and one whose record does not replay', async () => {
    const cwd = await project({ invoices: '2026-10-20T10:00:00.000Z', customers: '2026-10-25T10:00:00.000Z' })
    const at = '2026-10-26T10:00:00.000Z'
    const result = (step: string) =>
      JSON.stringify({ at, kind: 'result', step, attempt: 1, outcome: { result: 'passed', decisions: [] } })
    commitRecordsOnRemote(cwd, {
      files: {
        'docs/features/payroll/.pipeline/feature/log.jsonl': `${JSON.stringify({ at, kind: 'start' })}\n`,
        'docs/features/customers/.pipeline/01/log.jsonl': `${result('implement')}\n${result('deploy')}\n`,
      },
      message: 'a record that does not parse, and one that does not replay',
    })

    const { statuses, unreadable } = await featureStatuses({
      cwd,
      limit: 5,
      createRecordReads: branchRecordReads,
      env: {},
    })

    expect(statuses.map(({ view }) => view.feature)).toEqual(['invoices'])
    expect(unreadableLines(unreadable)).toEqual([
      expect.stringMatching(/^customers {2}unreadable: the records of feature customers do not replay: .+$/),
      expect.stringMatching(
        /^payroll {2}unreadable: <features>\/payroll\/\.pipeline\/feature\/log\.jsonl, line 1, does not parse: .+$/,
      ),
    ])
  })

  it('lists a feature whose record does not parse beyond the latest, and one whose record does not replay only among them', async () => {
    const cwd = await project({ invoices: '2026-10-20T10:00:00.000Z', customers: '2026-10-10T10:00:00.000Z' })
    const at = '2026-10-11T10:00:00.000Z'
    const result = (step: string) =>
      JSON.stringify({ at, kind: 'result', step, attempt: 1, outcome: { result: 'passed', decisions: [] } })
    commitRecordsOnRemote(cwd, {
      files: {
        'docs/features/payroll/.pipeline/feature/log.jsonl': `${JSON.stringify({ at, kind: 'start' })}\n`,
        'docs/features/customers/.pipeline/01/log.jsonl': `${result('implement')}\n${result('deploy')}\n`,
      },
      message: 'an older record that does not replay, and one that does not parse',
    })

    const { statuses, unreadable } = await featureStatuses({
      cwd,
      limit: 1,
      createRecordReads: branchRecordReads,
      env: {},
    })

    expect(statuses.map(({ view }) => view.feature)).toEqual(['invoices'])
    expect(unreadable.map(({ feature }) => feature)).toEqual(['payroll'])
  })

  it('fails the listing on a records store error, instead of listing the feature as unreadable', async () => {
    const cwd = await project({ invoices: '2026-10-20T10:00:00.000Z' })
    const droppedConnection: CreateRecordReads = (config, context) => {
      const reads = branchRecordReads(config, context)
      return {
        ...reads,
        read: async () => {
          throw new Error('connection 3 to 127.0.0.1:27017 closed')
        },
      }
    }

    await expect(featureStatuses({ cwd, limit: 5, createRecordReads: droppedConnection, env: {} })).rejects.toThrow(
      'connection 3 to 127.0.0.1:27017 closed',
    )
  })

  it('names the unreadable features when no other feature is left to resume', async () => {
    const cwd = await project({})
    const at = '2026-10-26T10:00:00.000Z'
    commitRecordsOnRemote(cwd, {
      files: { 'docs/features/payroll/.pipeline/feature/log.jsonl': `${JSON.stringify({ at, kind: 'start' })}\n` },
      message: 'a record that does not parse',
    })

    const refused = pickResumable(cwd, branchRecordReads)

    await expect(refused).rejects.toBeInstanceOf(RecordError)
    await expect(refused).rejects.toThrow(
      /^no feature reads to resume:\npayroll {2}unreadable: <features>\/payroll\/\.pipeline\/feature\/log\.jsonl, line 1, does not parse: .+$/,
    )
  })

  it('prints only the unreadable features, once each, when no feature reads', async () => {
    const cwd = await project({})
    const at = '2026-10-26T10:00:00.000Z'
    commitRecordsOnRemote(cwd, {
      files: { 'docs/features/payroll/.pipeline/feature/log.jsonl': `${JSON.stringify({ at, kind: 'start' })}\n` },
      message: 'a record that does not parse',
    })
    holdLock(cwd, 'payroll')

    const { status, stdout, stderr } = spawnSync(process.execPath, [bin, 'status', '--cwd', cwd], { encoding: 'utf8' })

    expect({ status, stderr }).toEqual({ status: 0, stderr: '' })
    expect(stdout).toMatch(
      /^payroll {2}unreadable: <features>\/payroll\/\.pipeline\/feature\/log\.jsonl, line 1, does not parse: [^\n]+\n$/,
    )
  })

  it('prints the unreadable features above the features that read', async () => {
    const cwd = await project({ invoices: '2026-10-20T10:00:00.000Z' })
    const at = '2026-10-26T10:00:00.000Z'
    commitRecordsOnRemote(cwd, {
      files: { 'docs/features/payroll/.pipeline/feature/log.jsonl': `${JSON.stringify({ at, kind: 'start' })}\n` },
      message: 'a record that does not parse',
    })
    // WARNING: without a live lock, `bernard status` asks the Coder runner whether it drives the running step of invoices, and CI has no `coder`.
    holdLock(cwd, 'invoices')

    const { status, stdout, stderr } = spawnSync(process.execPath, [bin, 'status', '--cwd', cwd], { encoding: 'utf8' })

    expect({ status, stderr }).toEqual({ status: 0, stderr: '' })
    expect(stdout).toMatch(
      new RegExp(
        `^payroll {2}unreadable: <features>/payroll/\\.pipeline/feature/log\\.jsonl, line 1, does not parse: [^\\n]+\\ninvoices {2,}1/2 done, in progress {2,}[^\\n]*running, process ${process.pid}\\n$`,
      ),
    )
  })

  it.for(['fr_FR.UTF-8', 'en_US.UTF-8'])(
    'prints the dates of a feature, in the listing and in its detail, as YYYY-MM-DD HH:mm in the local time zone, with LANG=%s',
    async (locale) => {
      const cwd = await project({ invoices: '2026-10-20T10:00:00.000Z' })
      // WARNING: without a live lock, `bernard status` asks the Coder runner whether it drives the running step of invoices, and CI has no `coder`.
      holdLock(cwd, 'invoices')

      const status = (...args: string[]) =>
        spawnSync(process.execPath, [bin, 'status', ...args, '--cwd', cwd], {
          encoding: 'utf8',
          // biome-ignore lint/style/noProcessEnv: the CLI finds git on the machine's PATH
          env: { ...process.env, LANG: locale, LC_ALL: locale, TZ: 'Asia/Tokyo' },
        })

      const listing = status()
      const detail = status('invoices')

      expect([listing.stderr, detail.stderr]).toEqual(['', ''])
      expect(listing.stdout).toBe(
        `invoices  ${'1/2 done, in progress'.padEnd(34)}  2026-10-20 19:00  running, process ${process.pid}\n`,
      )
      expect(detail.stdout.split('\n')[0]).toMatch(
        new RegExp(
          `^feature invoices · last activity 2026-10-20 19:00 · running, process ${process.pid} since \\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}: \`bernard attach invoices -C .+\` follows it$`,
        ),
      )
    },
  )

  it('refuses a feature without a record, as one that has no record', async () => {
    const refused = featureStatus({
      cwd,
      feature: FeatureName.parse('payroll'),
      createRecordReads: branchRecordReads,
      env: {},
    })
    await expect(refused).rejects.toBeInstanceOf(NoRecordError)
    await expect(refused).rejects.toThrow('feature payroll has no record on origin/bernard/records')
  })

  it('reads the record of a tracker key under its lowercase id only when asked to retry it', async () => {
    const cwd = await project({ 'abc-1': '2026-10-20T10:00:00.000Z' })
    const key = FeatureName.parse('ABC-1')

    expect(
      (await recordedStatus({ cwd, feature: key, retryLowercase: true, createRecordReads: branchRecordReads, env: {} }))
        ?.view.feature,
    ).toBe('abc-1')
    expect(await recordedStatus({ cwd, feature: key, createRecordReads: branchRecordReads, env: {} })).toBeUndefined()
  })

  it('gives undefined for a feature without a record', async () => {
    const cwd = await project({ invoices: '2026-10-20T10:00:00.000Z' })
    const payroll = FeatureName.parse('payroll')

    expect(
      await recordedStatus({
        cwd,
        feature: payroll,
        retryLowercase: true,
        createRecordReads: branchRecordReads,
        env: {},
      }),
    ).toBeUndefined()
  })

  it('surfaces a remote that cannot be fetched as a RecordError', async () => {
    const cwd = await project({ invoices: '2026-10-20T10:00:00.000Z' })
    git(cwd, 'remote', 'set-url', 'origin', join(cwd, 'gone.git'))
    const refused = recordedStatus({ cwd, feature: id.FEATURE, createRecordReads: branchRecordReads, env: {} })
    await expect(refused).rejects.toBeInstanceOf(RecordError)
    await expect(refused).rejects.not.toBeInstanceOf(NoRecordError)
  })
})
