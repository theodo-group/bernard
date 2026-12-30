import { ActorId } from '@bernard/contracts/actor-id'
import { BranchName, FeatureName, HandoffName, StepId, TicketId } from '@bernard/contracts/ids'
import { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import type { Tracker } from '@bernard/contracts/tracker'
import type { Session, StepOutcome, StepRequest } from '@bernard/orchestrator/step/step'
import type { TicketRef } from '@bernard/orchestrator/ticket/ticket-ref'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { ConfigError } from '#cli/config.ts'
import type { Runner } from '#cli/runners/runner.ts'
import { refuseTrackedKey, titleOfInput, withTrackerKeys } from './tracker.ts'

const unused = () => Promise.reject(new Error('not used here'))
const noWarning = (line: string) => {
  throw new Error(`unexpected warning: ${line}`)
}

/** The record of feature `data-7`, started from `DATA-7`, whose tickets step gave ticket 01 the key `DATA-15`. */
const recordOfData7 = [
  { kind: 'start', name: 'default', pipeline: {}, trackerKey: 'DATA-7' },
  {
    kind: 'result',
    step: StepId.parse('tickets'),
    attempt: 1,
    outcome: passed({ id: id.FIRST_TICKET, dependsOn: [], trackerKey: 'DATA-15' }),
  },
]
  .map((line) => JSON.stringify(line))
  .join('\n')

/** The records of a project where feature `data-7` tracks `DATA-7` and `DATA-15`. */
const records = (others: { feature: FeatureName; record: string }[] = []) => {
  const reads = { count: 0 }
  return {
    reads,
    all: async () => {
      reads.count += 1
      return [...others, { feature: FeatureName.parse('data-7'), record: recordOfData7 }]
    },
  }
}

/** A runner whose every step ends on `outcome`. */
function runner(outcome: StepOutcome, { session }: { session?: Session } = {}): Runner {
  return {
    run: async () => ({ outcome, ...(session && { session }) }),
    rejoin: async () => ({ outcome, ...(session && { session }) }),
    prepare: unused,
    release: unused,
    park: unused,
    releaseFeature: unused,
    parkFeature: unused,
    packFiles: unused,
    placeFile: unused,
    publishDocuments: unused,
    readyWorkingCopy: unused,
    stopAttached: unused,
    readTicketFile: unused,
    discard: unused,
    restartFeature: unused,
    featureSlug: unused,
  }
}

/** A tracker whose project holds `DATA-12` (the feature's own key), `DATA-14`, `DATA-15` and `DATA-16`. */
const tracker: Tracker = {
  keyOf: (value) => (/^[A-Z]+-\d+$/.test(value) ? value : undefined),
  featureOf: (key) => key.toLowerCase(),
  read: unused,
  exists: async (key) => ['DATA-12', 'DATA-14', 'DATA-15', 'DATA-16'].includes(key),
  checkStatuses: unused,
  open: unused,
  move: unused,
  create: unused,
  link: unused,
}

const request = (step: string, trackerKey?: string): StepRequest => ({
  ref: new AttemptRef(new ActorId(FeatureName.parse('data-12')), { step: StepId.parse(step), attempt: 1 }),
  prompt: { params: {} },
  subagents: [],
  handoff: HandoffName.parse(step),
  maxSilence: 60_000,
  branch: BranchName.parse('feat/data-12'),
  baseBranch: id.MAIN_BRANCH,
  ...(trackerKey !== undefined && { trackerKey }),
})
function passed(...tickets: TicketRef[]): StepOutcome {
  return { result: 'passed', decisions: [], tickets }
}
const ticket = (id: string, trackerKey?: string): TicketRef => ({
  id: TicketId.parse(id),
  dependsOn: [],
  ...(trackerKey !== undefined && { trackerKey }),
})

const withKeys = (inner: Runner, options: Partial<Parameters<typeof withTrackerKeys>[1]> = {}) =>
  withTrackerKeys(inner, { tracker, records: records(), warn: noWarning, ...options })

describe('the tracker keys of the tickets step', () => {
  it('reads the records of every feature once', async () => {
    const fakeRecords = records()
    await withKeys(runner(passed(ticket('01', 'DATA-14'), ticket('02', 'DATA-16'))), { records: fakeRecords }).run(
      request('tickets'),
    )

    expect(fakeRecords.reads.count).toBe(1)
  })

  it('leaves an outcome whose keys are issues of the project, and tickets without a key, untouched', async () => {
    const outcome = passed(ticket('01', 'DATA-14'), ticket('02'), ticket('03', 'DATA-16'))
    expect(await withKeys(runner(outcome)).run(request('tickets', 'DATA-12'))).toEqual({ outcome })
  })

  it("records the canonical key the tracker's keyOf returns, and checks that one", async () => {
    const numbered: Tracker = {
      ...tracker,
      keyOf: (value) => (/^#?[1-9][0-9]*$/.test(value) ? `#${value.replace('#', '')}` : undefined),
      exists: async (key) => ['#14', '#16'].includes(key),
    }
    const ran = await withKeys(runner(passed(ticket('01', '14'), ticket('02', '#16'))), { tracker: numbered }).run(
      request('tickets', '#12'),
    )

    expect(ran.outcome).toEqual(passed(ticket('01', '#14'), ticket('02', '#16')))
  })

  it("fails the step on a key the tracker's keyOf refuses, as not an issue of the project", async () => {
    const { outcome } = await withKeys(runner(passed(ticket('01', 'junk'))), {
      tracker: { ...tracker, exists: async () => true },
    }).run(request('tickets', 'DATA-12'))

    expect(outcome).toMatchObject({
      result: 'failed',
      error: "ticket 01's tracker key junk is not an issue of the tracker's project",
    })
  })

  it.each([
    {
      title: 'a key the project does not hold',
      keyed: ticket('01', 'DATA-99'),
      error: "ticket 01's tracker key DATA-99 is not an issue",
    },
    {
      title: 'a key of another project',
      keyed: ticket('01', 'OPS-1'),
      error: "ticket 01's tracker key OPS-1 is not an issue",
    },
    {
      title: "the feature's own key",
      keyed: ticket('01', 'DATA-12'),
      error: "ticket 01's tracker key DATA-12 is the feature's own issue",
    },
    {
      title: "a key another feature's ticket tracks",
      keyed: ticket('01', 'DATA-15'),
      error: "ticket 01's tracker key DATA-15 is already tracked by feature data-7",
    },
    {
      title: 'the key another feature started from',
      keyed: ticket('01', 'DATA-7'),
      error: "ticket 01's tracker key DATA-7 is already tracked by feature data-7",
    },
  ])('fails the step on $title, naming the ticket and the key', async ({ keyed, error }) => {
    const { outcome } = await withKeys(runner(passed(keyed, ticket('02')))).run(request('tickets', 'DATA-12'))
    expect(outcome).toMatchObject({ result: 'failed', failureClass: 'unknown-tracker-key' })
    expect(outcome.error).toContain(error)
  })

  it('keeps the session of a tickets step it fails on an unknown key', async () => {
    const session = { usage: { durationMs: 900, inputTokens: 4 }, model: 'claude-opus-5-5', effort: 'high' } as const
    const ran = await withKeys(runner(passed(ticket('01', 'DATA-99')), { session })).run(request('tickets', 'DATA-12'))
    expect(ran).toMatchObject({ outcome: { result: 'failed', failureClass: 'unknown-tracker-key' }, session })
  })

  it('fails the step on a key two tickets share, naming both', async () => {
    const { outcome } = await withKeys(runner(passed(ticket('01', 'DATA-14'), ticket('02', 'DATA-14')))).run(
      request('tickets'),
    )
    expect(outcome.result).toBe('failed')
    expect(outcome.error?.split('\n')).toEqual([
      "ticket 01's tracker key DATA-14 is shared with another ticket",
      "ticket 02's tracker key DATA-14 is shared with another ticket",
    ])
  })

  it('fails the step on a key when the project sets no tracker', async () => {
    const { outcome } = await withKeys(runner(passed(ticket('01', 'DATA-14'))), { tracker: undefined }).run(
      request('tickets'),
    )
    expect(outcome).toMatchObject({ result: 'failed', failureClass: 'unknown-tracker-key' })
    expect(outcome.error).toContain('the project sets no `adapters.tracker`')
  })

  it('leaves the other steps, and a tickets step that did not pass, untouched', async () => {
    const keyed = passed(ticket('01', 'DATA-99'))
    expect(await withKeys(runner(keyed)).run(request('plan'))).toEqual({
      outcome: keyed,
    })
    const failed: StepOutcome = { ...keyed, result: 'failed' }
    expect(await withKeys(runner(failed)).run(request('tickets'))).toEqual({
      outcome: failed,
    })
  })

  it("checks the keys of the other features' records past one that cannot be read, warning of it", async () => {
    const warnings: string[] = []
    const unreadable = { feature: FeatureName.parse('data-3'), record: '{"kind":"note"}' }
    const { outcome } = await withKeys(runner(passed(ticket('01', 'DATA-15'))), {
      records: records([unreadable]),
      warn: (line) => warnings.push(line),
    }).run(request('tickets', 'DATA-12'))
    expect(outcome.error).toContain("ticket 01's tracker key DATA-15 is already tracked by feature data-7")
    expect(warnings).toEqual([expect.stringContaining('the tracker keys of feature data-3 are not checked')])
  })

  it('rejects when the tracker cannot be asked, rather than failing the step', async () => {
    const down: Tracker = { ...tracker, exists: () => Promise.reject(new Error('Jira is down')) }
    await expect(
      withKeys(runner(passed(ticket('01', 'DATA-14'))), { tracker: down }).run(request('tickets')),
    ).rejects.toThrow('Jira is down')
  })
})

describe('a feature started from a tracker issue', () => {
  const refusing = ({
    feature,
    trackerKey,
    others = [],
    warn = noWarning,
  }: {
    feature: string
    trackerKey: string
    others?: { feature: FeatureName; record: string }[]
    warn?: (line: string) => void
  }) => refuseTrackedKey(records(others), { feature: FeatureName.parse(feature), trackerKey, warn })

  it('is refused on an issue another feature tracks, naming that feature', async () => {
    const start = refusing({ feature: 'data-15', trackerKey: 'DATA-15' })
    await expect(start).rejects.toBeInstanceOf(ConfigError)
    await expect(start).rejects.toThrow('the tracker issue DATA-15 is already tracked by feature data-7')
  })

  it('is refused on an issue another feature tracks past a record that cannot be read, warning of it', async () => {
    const warnings: string[] = []
    const unreadable = { feature: FeatureName.parse('data-3'), record: 'not json' }
    const start = refusing({
      feature: 'data-15',
      trackerKey: 'DATA-15',
      others: [unreadable],
      warn: (line) => warnings.push(line),
    })
    await expect(start).rejects.toThrow('the tracker issue DATA-15 is already tracked by feature data-7')
    expect(warnings).toEqual([expect.stringContaining('the tracker keys of feature data-3 are not checked')])
  })

  it('is refused on an issue another feature holds in its start line alone, before its tickets step', async () => {
    const started = {
      feature: FeatureName.parse('data-3'),
      record: JSON.stringify({ kind: 'start', name: 'default', pipeline: {}, trackerKey: 'DATA-12' }),
    }
    await expect(refusing({ feature: 'data-12', trackerKey: 'DATA-12', others: [started] })).rejects.toThrow(
      'the tracker issue DATA-12 is already tracked by feature data-3',
    )
  })

  it('is refused on an issue another feature created for one of its tickets, which only its tracked line holds', async () => {
    const created = {
      feature: FeatureName.parse('data-3'),
      record: [
        { kind: 'start', name: 'default', pipeline: {} },
        { kind: 'tracked', ticket: id.FIRST_TICKET, trackerKey: 'DATA-16' },
      ]
        .map((line) => JSON.stringify(line))
        .join('\n'),
    }
    await expect(refusing({ feature: 'data-16', trackerKey: 'DATA-16', others: [created] })).rejects.toThrow(
      'the tracker issue DATA-16 is already tracked by feature data-3',
    )
  })

  it('starts on an issue no other feature tracks, and on its own when it starts again', async () => {
    await expect(refusing({ feature: 'data-12', trackerKey: 'DATA-12' })).resolves.toBeUndefined()
    await expect(refusing({ feature: 'data-7', trackerKey: 'DATA-7' })).resolves.toBeUndefined()
  })
})

describe('titleOfInput', () => {
  it('reads the title of an issue from the first line of the input', () => {
    expect(titleOfInput('# Export the invoices\n\nAs an accountant')).toBe('Export the invoices')
    expect(titleOfInput('#Pay the staff')).toBe('Pay the staff')
  })

  it('has no title when the first line is empty once the heading marks are stripped', () => {
    expect(titleOfInput('#\n\nbody')).toBeUndefined()
  })
})
