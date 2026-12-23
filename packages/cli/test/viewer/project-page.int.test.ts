import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadConfig } from '#cli/config.ts'
import { projectPage } from '#cli/project-page/project-page.ts'
import type { ScratchProject } from '#cli-test/helpers/projects/scratch-project.ts'
import { branchRecordReads } from '#cli-test/helpers/records/branch-records.ts'
import {
  FIRST,
  type Fixture,
  failed,
  mergedProject,
  parking,
  plain,
  reviewed,
} from '#cli-test/helpers/records/merged-records.ts'

const usage = (durationMs: number, extra: object = {}) => ({ usage: { durationMs, ...extra } })

const FEATURES: Record<string, Fixture> = {
  invoices: {
    script: {
      pipeline: plain,
      at: '2026-10-20T10:00:00.000Z',
      sessions: {
        '01:implement': [usage(4000, { inputTokens: 10, outputTokens: 5, costUsd: 0.5 })],
        ':plan': [usage(1000, { costUsd: 0.25 })],
      },
    },
  },
  payroll: {
    script: {
      pipeline: plain,
      at: '2026-10-25T10:00:00.000Z',
      sessions: { '01:implement': [usage(2000, { inputTokens: 20, outputTokens: 6, aiCredits: 4 })] },
    },
  },
  shipped: { script: { pipeline: plain, at: '2026-10-30T10:00:00.000Z' } },
  stuck: {
    script: {
      pipeline: plain,
      at: '2026-11-02T10:00:00.000Z',
      steps: { '01:implement': [{ result: 'blocked', error: 'no access', decisions: [] }] },
    },
  },
  live: { script: { pipeline: plain, at: '2026-11-05T10:00:00.000Z', steps: { '01:implement': ['hang'] } } },
  broken: {
    script: { pipeline: plain, at: '2026-11-06T10:00:00.000Z' },
    tamper: (text) => text.replaceAll('"step":"implement"', '"step":"validate"'),
  },
  garbled: {
    script: { pipeline: plain, at: '2026-11-07T10:00:00.000Z' },
    tamper: (text) => `<<<<<<< HEAD\n${text}`,
  },
}

describe.concurrent('the project page payload', () => {
  let scratch: ScratchProject
  let read: ReturnType<typeof projectPage>
  // WARNING: building the records spawns dozens of git processes, too slow for the default timeout when the suite runs in parallel.
  beforeAll(async () => {
    scratch = await mergedProject(FEATURES)
    const config = await loadConfig(`${scratch.cwd}/.factory`)
    read = projectPage(config, { cwd: scratch.cwd, createRecordReads: branchRecordReads, env: {} })
  }, 120_000)

  afterAll(() => scratch.remove())

  const states = async (filters: Parameters<typeof read>[0]) =>
    Object.fromEntries((await read(filters, 'one')).features.map(({ feature, state }) => [feature, state]))

  it('derives each feature state: done when every actor is, blocked when one waits, else in progress', async () => {
    expect(await states({})).toEqual({
      invoices: 'done',
      payroll: 'done',
      shipped: 'done',
      stuck: 'blocked',
      live: 'in progress',
    })
  })

  it('lists the most recently active feature first, with its dates, tickets and attempts', async () => {
    const { features } = await read({}, 'one')
    expect(features.map(({ feature }) => feature)).toEqual(['live', 'stuck', 'shipped', 'payroll', 'invoices'])
    expect(features.find(({ feature }) => feature === 'stuck')).toEqual({
      feature: 'stuck',
      state: 'blocked',
      startedAt: '2026-11-02T10:00:00.000Z',
      lastActivity: '2026-11-02T10:00:00.000Z',
      attempts: 3,
      durationMs: 0,
      ticketsDone: 0,
      ticketsTotal: 1,
      delivered: [],
      interventions: [],
    })
  })

  it('prices a feature in USD or in AI credits apart, and sums its durations', async () => {
    const { features } = await read({}, 'one')
    expect(features.find(({ feature }) => feature === 'invoices')).toEqual({
      feature: 'invoices',
      state: 'done',
      startedAt: '2026-10-20T10:00:00.000Z',
      lastActivity: '2026-10-20T10:00:00.000Z',
      attempts: 5,
      costUsd: 0.75,
      durationMs: 5000,
      ticketsDone: 1,
      ticketsTotal: 1,
      delivered: [FIRST],
      interventions: [],
    })
    const payroll = features.find(({ feature }) => feature === 'payroll')
    expect(payroll).toMatchObject({ aiCredits: 4, durationMs: 2000 })
    expect(payroll).not.toHaveProperty('costUsd')
  })

  it('counts a feature that ended on its report, as done', async () => {
    const { features, totals } = await read({}, 'one')
    expect(features.find(({ feature }) => feature === 'shipped')).toMatchObject({
      state: 'done',
      ticketsDone: 1,
      ticketsTotal: 1,
    })
    expect(totals.features).toBe(5)
  })

  it('totals the features, tickets, attempts, cost, credits, tokens and time, USD and credits apart', async () => {
    expect((await read({}, 'one')).totals).toEqual({
      features: 5,
      ticketsDone: 3,
      ticketsTotal: 5,
      attempts: 20,
      timedAttempts: 3,
      durationMs: 7000,
      costUsd: 0.75,
      aiCredits: 4,
      inputTokens: 30,
      outputTokens: 11,
    })
  })

  it('profiles the steps with the digest’s rates, over the records of the kept features', async () => {
    const { steps } = await read({}, 'one')
    expect(steps.find(({ step }) => step === 'implement')).toMatchObject({
      attempts: 4,
      costUsd: 0.5,
      aiCredits: 4,
      passedAfterRetryRate: 0,
      notPassedRate: 0.25,
    })
    const { steps: stuck } = await read({ states: ['blocked'] }, 'one')
    const profile = {
      attempts: 1,
      passedAfterRetryRate: 0,
      totalMs: 0,
      models: [],
      tiers: [],
      efforts: [],
      withoutUsage: 1,
      withoutModel: 1,
      machines: [],
      withoutMachine: 1,
      interventions: 0,
    }
    expect(stuck).toEqual([
      { step: 'plan', firstPassRate: 1, notPassedRate: 0, ...profile },
      { step: 'tickets', firstPassRate: 1, notPassedRate: 0, ...profile },
      { step: 'implement', firstPassRate: 0, notPassedRate: 1, ...profile },
    ])
  })

  it('skips a feature whose records do not replay or cannot be parsed, and lists it with its reason', async () => {
    const { skipped, features } = await read({}, 'one')
    expect(skipped).toEqual([
      { feature: 'broken', reason: expect.stringContaining('the records of feature broken do not replay') },
      { feature: 'garbled', reason: expect.stringContaining('garbled/.pipeline/01/log.jsonl, line 1, is not JSON') },
    ])
    expect(features).toHaveLength(5)
  })

  it('keeps the features of each state asked, in progress included', async () => {
    expect(await states({ states: ['blocked'] })).toEqual({ stuck: 'blocked' })
    expect(await states({ states: ['in progress'] })).toEqual({ live: 'in progress' })
    expect(Object.keys(await states({ states: ['done'] })).toSorted()).toEqual(['invoices', 'payroll', 'shipped'])
    expect(Object.keys(await states({ states: ['blocked', 'in progress'] })).toSorted()).toEqual(['live', 'stuck'])
  })

  it('keeps the features started within a date range, its both ends included', async () => {
    expect(Object.keys(await states({ from: '2026-10-25', to: '2026-11-02' })).toSorted()).toEqual([
      'payroll',
      'shipped',
      'stuck',
    ])
    expect(Object.keys(await states({ from: '2026-11-02' })).toSorted()).toEqual(['live', 'stuck'])
    expect(Object.keys(await states({ to: '2026-10-20' }))).toEqual(['invoices'])
  })

  it('keeps the features of a state within a date range, and the totals follow them, the config does not', async () => {
    const all = await read({}, 'one')
    const narrowed = await read({ states: ['done'], from: '2026-10-21' }, 'one')
    expect(narrowed.features.map(({ feature }) => feature)).toEqual(['shipped', 'payroll'])
    expect(narrowed.totals).toMatchObject({ features: 2, aiCredits: 4, durationMs: 2000, ticketsTotal: 2 })
    expect(narrowed.totals).not.toHaveProperty('costUsd')
    expect(narrowed.steps.find(({ step }) => step === 'implement')).toMatchObject({ attempts: 2 })
    expect(narrowed.config).toEqual(all.config)
  })

  it('serves an empty page when the filters keep nothing', async () => {
    const empty = await read({ from: '2027-01-01' }, 'one')
    expect(empty.features).toEqual([])
    expect(empty.steps).toEqual([])
    expect(empty.totals).toEqual({
      features: 0,
      ticketsDone: 0,
      ticketsTotal: 0,
      attempts: 0,
      timedAttempts: 0,
      durationMs: 0,
    })
  })
})

describe('the project page payload on records with other dates', () => {
  let scratch: ScratchProject
  let config: Awaited<ReturnType<typeof loadConfig>>
  beforeAll(async () => {
    scratch = await mergedProject({
      spread: {
        script: { pipeline: plain, at: '2026-11-10T10:00:00.000Z' },
        tamper: (text) => text.replace('2026-11-10T10:00:00.000Z', '2026-09-01T10:00:00.000Z'),
      },
      untimed: { script: { pipeline: plain }, untimed: true },
    })
    config = await loadConfig(`${scratch.cwd}/.factory`)
  }, 120_000)

  afterAll(() => scratch.remove())

  const pageOf = () => projectPage(config, { cwd: scratch.cwd, createRecordReads: branchRecordReads, env: {} })
  const started = async (filters: Parameters<ReturnType<typeof pageOf>>[0]) =>
    Object.fromEntries((await pageOf()(filters, 'one')).features.map(({ feature, startedAt }) => [feature, startedAt]))

  it('dates a feature by its first record line, apart from its last activity', async () => {
    const { features } = await pageOf()({}, 'one')
    expect(features.find(({ feature }) => feature === 'spread')).toMatchObject({
      startedAt: '2026-09-01T10:00:00.000Z',
      lastActivity: '2026-11-10T10:00:00.000Z',
    })
  })

  it('applies the date range to the date a feature started, not to its last activity', async () => {
    expect(Object.keys(await started({ from: '2026-10-01' }))).toEqual([])
    expect(Object.keys(await started({ from: '2026-08-01', to: '2026-09-30' }))).toEqual(['spread'])
  })

  it('dates a feature whose record lines carry no date at the epoch, which a start date drops', async () => {
    expect((await started({})).untimed).toBe('1970-01-01T00:00:00.000Z')
    expect(await started({ from: '2000-01-01' })).not.toHaveProperty('untimed')
  })

  it('reads the records once for the calls in flight together', async () => {
    let reads = 0
    const page = projectPage(config, {
      cwd: scratch.cwd,
      env: {},
      createRecordReads: (...args) => {
        reads += 1
        return branchRecordReads(...args)
      },
    })

    const [first, second] = await Promise.all([page({}, 'one'), page({ states: ['done'] }, 'one')])

    expect(reads).toBe(1)
    expect(first.features).toHaveLength(2)
    expect(second.features).toHaveLength(2)
  })

  it('filters the records it read for a reading again, and reads them anew for a new reading', async () => {
    let reads = 0
    const page = projectPage(config, {
      cwd: scratch.cwd,
      env: {},
      createRecordReads: (...args) => {
        reads += 1
        return branchRecordReads(...args)
      },
    })

    await page({}, 'one')
    const narrowed = await page({ from: '2026-08-01', to: '2026-09-30' }, 'one')
    expect(reads).toBe(1)
    expect(narrowed.features.map(({ feature }) => feature)).toEqual(['spread'])

    await page({}, 'two')
    expect(reads).toBe(2)
  })

  it('reads the records again for the same reading once a read of them failed', async () => {
    let reads = 0
    const page = projectPage(config, {
      cwd: scratch.cwd,
      env: {},
      createRecordReads: (...args) => {
        reads += 1
        if (reads === 1) {
          throw new Error('the records branch is unreachable')
        }
        return branchRecordReads(...args)
      },
    })

    await expect(page({}, 'one')).rejects.toThrow('the records branch is unreachable')
    expect((await page({}, 'one')).features).toHaveLength(2)
    expect(reads).toBe(2)
  })
})

describe('the project page payload on a feature whose step crashed', () => {
  let scratch: ScratchProject
  let config: Awaited<ReturnType<typeof loadConfig>>
  beforeAll(async () => {
    scratch = await mergedProject({
      crashed: {
        script: {
          pipeline: plain,
          at: '2026-11-10T10:00:00.000Z',
          steps: { '01:implement': [new Error('died')] },
          sessions: { '01:implement': [usage(7000, { costUsd: 0.5 })] },
        },
      },
    })
    config = await loadConfig(`${scratch.cwd}/.factory`)
  }, 120_000)

  afterAll(() => scratch.remove())

  it('counts a crash as an attempt, with the usage it holds, in its feature row and the totals', async () => {
    const page = await projectPage(config, { cwd: scratch.cwd, createRecordReads: branchRecordReads, env: {} })(
      {},
      'one',
    )
    expect(page.features).toEqual([
      expect.objectContaining({ feature: 'crashed', attempts: 6, durationMs: 7000, costUsd: 0.5 }),
    ])
    expect(page.totals).toMatchObject({ attempts: 6, durationMs: 7000, costUsd: 0.5 })
  })
})

describe('the project page payload on records a human stepped into', () => {
  let scratch: ScratchProject
  let read: ReturnType<typeof projectPage>
  beforeAll(async () => {
    scratch = await mergedProject({
      reviewed: {
        script: {
          pipeline: reviewed,
          at: '2026-11-03T10:00:00.000Z',
          changes: 'Split the feature.',
          trackerKey: 'DATA-14',
          input: '# Export the invoices\n\nAs an accountant, I export the month.',
          factory: { version: '0.3.2' },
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
        script: {
          pipeline: plain,
          at: '2026-11-12T10:00:00.000Z',
          trackerKey: 'DATA-15',
          input: '#Pay the staff',
          factory: { version: '0.4.0', overlay: '0123456789abcdef0123456789abcdef01234567' },
        },
      },
    })
    const config = await loadConfig(`${scratch.cwd}/.factory`)
    read = projectPage(config, { cwd: scratch.cwd, createRecordReads: branchRecordReads, env: {} })
  }, 120_000)

  afterAll(() => scratch.remove())

  const interventions = async () =>
    Object.fromEntries((await read({}, 'one')).features.map(({ feature, interventions }) => [feature, interventions]))

  it('lists the changes a human requested and the retry they ran, with their step, not the merge they recorded', async () => {
    expect(await interventions()).toEqual({
      clean: [],
      reviewed: [{ event: 'gate.changesRequested', ticket: FIRST, step: 'review', at: '2026-11-03T10:00:00.000Z' }],
      retried: [{ event: 'retry', ticket: FIRST, step: 'implement', at: '2026-11-04T10:00:00.000Z' }],
    })
  })

  it('names a feature by its tracker key and the title of its issue, its factory by the start of its record', async () => {
    const { features } = await read({}, 'one')
    const named = Object.fromEntries(
      features.map(({ feature, trackerKey, title, factory }) => [feature, { trackerKey, title, factory }]),
    )
    expect(named).toEqual({
      reviewed: { trackerKey: 'DATA-14', title: 'Export the invoices', factory: { version: '0.3.2' } },
      retried: { trackerKey: undefined, title: undefined, factory: undefined },
      clean: {
        trackerKey: 'DATA-15',
        title: 'Pay the staff',
        factory: { version: '0.4.0', overlay: '0123456789abcdef0123456789abcdef01234567' },
      },
    })
  })

  it('lists the tickets each feature delivered', async () => {
    const { features } = await read({}, 'one')
    expect(Object.fromEntries(features.map(({ feature, delivered }) => [feature, delivered]))).toEqual({
      reviewed: [FIRST],
      retried: [FIRST],
      clean: [FIRST],
    })
  })

  it('counts the interventions per step, per feature and per factory version, with the share of clean tickets', async () => {
    const { interventions: report } = await read({}, 'one')
    expect(report.byStep).toEqual({ steps: { review: 1, implement: 1 }, unknown: 0 })
    expect(report.matrix.rows).toEqual([
      {
        feature: 'clean',
        trackerKey: 'DATA-15',
        title: 'Pay the staff',
        cells: { steps: { review: 0, implement: 0 }, unknown: 0 },
      },
      { feature: 'retried', cells: { steps: { review: 0, implement: 1 }, unknown: 0 } },
      {
        feature: 'reviewed',
        trackerKey: 'DATA-14',
        title: 'Export the invoices',
        cells: { steps: { review: 1, implement: 0 }, unknown: 0 },
      },
    ])
    expect(report.firstPass).toEqual({ ticketsClean: 1, ticketsDelivered: 3, rate: 1 / 3 })
    expect(report.byFactory.map(({ version, interventions, features }) => [version, interventions, features])).toEqual([
      ['0.3.2', 1, 1],
      ['unknown', 1, 1],
      ['0.4.0 0123456', 0, 1],
    ])
  })

  it('narrows the intervention figures to the steps and features asked', async () => {
    const page = await read({ steps: ['implement'], features: ['DATA-14', 'retried'] }, 'one')
    expect(page.features.map(({ feature }) => feature)).toEqual(['retried', 'reviewed'])
    expect(page.interventions.byStep).toEqual({ steps: { implement: 1 }, unknown: 0 })
    expect(page.interventions.trend.month).toEqual([
      { period: '2026-11', feature: 'retried', step: 'implement', interventions: 1 },
    ])
  })

  it('gives each step profile the interventions a human made on it', async () => {
    const page = await read({}, 'one')
    expect(page.steps.find(({ step }) => step === 'implement')).toMatchObject({ interventions: 1 })
  })
})
