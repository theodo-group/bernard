import { join } from 'node:path'
import { FeatureName, StepId } from '@bernard/contracts/ids'
import type { OpenIssues, Tracker } from '@bernard/contracts/tracker'
import { id } from '@bernard/testing/ids'
import { afterEach, describe, expect, it } from 'vitest'
import { ConfigError, loadConfig } from '#cli/config.ts'
import { MissingVariablesError } from '#cli/trackers/missing-variables.ts'
import type { CreateTracker } from '#cli/trackers/tracker.ts'
import { viewerActions } from '#cli/viewer/actions.ts'
import { type ScratchProject, scratchProject } from '#cli-test/helpers/projects/scratch-project.ts'
import { createJsonlTelemetry } from '#cli-test/helpers/records/telemetry.ts'
import { createWorkspaceSlots } from '#cli-test/helpers/runs/workspace-slots.ts'

const JIRA = "{ type: 'jira', statuses: {} }"

const config = (tracker: string | undefined) => `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' }${tracker === undefined ? '' : `, tracker: ${tracker}`} },
  defaultPipeline: 'main',
}
`

const PIPELINES = `export default { pipelines: {
  main: {
    upstream: { start: 'tickets', steps: { tickets: { prompt: 'Do the step.', onPass: 'DELIVER' } } },
    downstream: { start: 'report', steps: { report: { prompt: 'Do the step.', onPass: 'DONE' } } }, delivery: { graphs: { ticket: { start: 'build', steps: { build: { prompt: 'Do the step.', onPass: 'report' }, report: { prompt: 'Do the step.', onPass: 'DONE' } } } } },
  },
} }
`

const lines = (...records: object[]) => records.map((line) => JSON.stringify(line)).join('\n')

const DATA_7 = {
  feature: FeatureName.parse('data-7'),
  record: lines(
    { kind: 'start', name: 'default', pipeline: {}, trackerKey: 'DATA-7' },
    {
      kind: 'result',
      step: StepId.parse('tickets'),
      attempt: 1,
      outcome: {
        result: 'passed',
        decisions: [],
        tickets: [{ id: id.FIRST_TICKET, title: 'Export', dependsOn: [], trackerKey: 'DATA-15' }],
      },
    },
  ),
}

const DATA_3 = {
  feature: FeatureName.parse('data-3'),
  record: lines(
    { kind: 'start', name: 'default', pipeline: {} },
    { kind: 'tracked', ticket: id.FIRST_TICKET, trackerKey: 'DATA-16' },
  ),
}

const OPEN: OpenIssues = {
  issues: [
    { key: 'DATA-21', title: 'Pay the staff', status: 'In Progress' },
    { key: 'DATA-7', title: 'Invoices' },
    { key: 'DATA-15', title: 'Export the invoices', status: 'To Do' },
    { key: 'DATA-16', title: 'Send the invoices' },
    { key: 'DATA-20', title: 'Refund a customer', status: 'To Do' },
  ],
  partial: false,
}

const unused = () => Promise.reject(new Error('not used here'))

function fakeTracker(open: Tracker['open']) {
  const checked: string[] = []
  const tracker: Tracker = {
    keyOf: (value) => value,
    featureOf: (key) => key.toLowerCase(),
    read: unused,
    exists: unused,
    checkStatuses: async () => {
      checked.push('checkStatuses')
    },
    open,
    move: unused,
    create: unused,
    link: unused,
  }
  return { tracker, checked }
}

let project: ScratchProject | undefined

afterEach(() => {
  project?.remove()
  project = undefined
})

async function actionsWith(
  tracker: string | undefined,
  {
    createTracker,
    records = [DATA_7, DATA_3],
    env = { JIRA_TOKEN: 'token' },
  }: {
    createTracker: CreateTracker
    records?: { feature: FeatureName; record: string }[]
    env?: Record<string, string | undefined>
  },
) {
  project = scratchProject({ config: config(tracker), pipelines: PIPELINES })
  const warnings: string[] = []
  const reads = { closed: 0 }
  const actions = viewerActions(await loadConfig(join(project.cwd, '.factory')), {
    cwd: project.cwd,
    env,
    user: 'Alice',
    adapterEnvs: [],
    createRunner: () => {
      throw new Error('the viewer starts no runner of its own')
    },
    createRecords: () => {
      throw new Error('the list writes no record')
    },
    createTelemetry: createJsonlTelemetry,
    createRecordReads: () => ({
      all: async () => records,
      close: async () => {
        reads.closed += 1
      },
      read: unused,
      tickets: unused,
      features: unused,
      readAttempt: unused,
      copyOf: async () => undefined,
    }),
    createTracker,
    findStranded: async () => [],
    createWorkspaceSlots,
    closing: new AbortController().signal,
    checkRunner: async () => {},
    createRunHost: unused,
    log: () => {},
    warn: (line) => warnings.push(line),
    bernard: ['unused'],
    isRefusal: (error): error is Error => error instanceof Error,
  })
  return { actions, warnings, reads }
}

describe('the viewer’s list of the tracker’s issues', () => {
  it('lists the open issues no feature tracks, leaving out a feature’s own issue and its tickets’', async () => {
    const built: { tracker: unknown; env: unknown }[] = []
    const { tracker } = fakeTracker(async () => OPEN)
    const { actions, warnings, reads } = await actionsWith(JIRA, {
      createTracker: async (config, env) => {
        built.push({ tracker: config, env })
        return tracker
      },
    })

    expect(await actions.trackerIssues?.()).toEqual({
      issues: [
        { key: 'DATA-21', title: 'Pay the staff', status: 'In Progress' },
        { key: 'DATA-20', title: 'Refund a customer', status: 'To Do' },
      ],
      partial: false,
    })
    expect(built).toEqual([{ tracker: { type: 'jira', statuses: {} }, env: { JIRA_TOKEN: 'token' } }])
    expect(warnings).toEqual([])
    expect(reads.closed).toBe(1)
  })

  it('skips a record that cannot be read with a warning, and still lists the issues', async () => {
    const { tracker } = fakeTracker(async () => OPEN)
    const unreadable = { feature: FeatureName.parse('data-9'), record: 'not json' }
    const { actions, warnings } = await actionsWith(JIRA, {
      createTracker: async () => tracker,
      records: [unreadable, DATA_7],
    })

    const listed = await actions.trackerIssues?.()

    expect(listed?.issues.map(({ key }) => key)).toEqual(['DATA-21', 'DATA-16', 'DATA-20'])
    expect(warnings).toEqual([expect.stringContaining('the tracker keys of feature data-9 are not checked')])
  })

  it('keeps a partial list partial, and never checks the tracker’s statuses', async () => {
    const { tracker, checked } = fakeTracker(async () => ({
      issues: [{ key: 'DATA-7', title: 'Invoices' }],
      partial: true,
    }))
    const { actions } = await actionsWith(JIRA, { createTracker: async () => tracker })

    expect(await actions.trackerIssues?.()).toEqual({ issues: [], partial: true })
    expect(checked).toEqual([])
  })

  it('builds the tracker at each list, so that the environment is read again', async () => {
    let built = 0
    const { tracker } = fakeTracker(async () => OPEN)
    const { actions } = await actionsWith(JIRA, {
      createTracker: async () => {
        built += 1
        return tracker
      },
    })
    expect(built).toBe(0)

    await actions.trackerIssues?.()
    await actions.trackerIssues?.()

    expect(built).toBe(2)
  })

  it('has no list without a tracker', async () => {
    const { actions } = await actionsWith(undefined, { createTracker: async () => undefined })

    expect(actions.trackerIssues).toBeUndefined()
  })

  it('warns of a missing variable with its detail and fails the list with a plain error, the viewer still built', async () => {
    const missing = new MissingVariablesError({ tracker: 'jira', variables: ['JIRA_TOKEN'], section: 'jira' })
    const { actions, warnings } = await actionsWith(JIRA, {
      createTracker: () => Promise.reject(missing),
      env: {},
    })

    const failed = actions.trackerIssues?.()

    await expect(failed).rejects.toThrow(/^the tracker is unavailable$/)
    await expect(failed).rejects.not.toBeInstanceOf(ConfigError)
    expect(warnings).toEqual([expect.stringContaining('`adapters.tracker` is jira: set JIRA_TOKEN')])
  })

  it('warns of a tracker that cannot list its issues with its detail, and fails the list with a plain error', async () => {
    const { tracker } = fakeTracker(() => Promise.reject(new Error('Jira answered 401 Unauthorized')))
    const { actions, warnings } = await actionsWith(JIRA, { createTracker: async () => tracker })

    await expect(actions.trackerIssues?.()).rejects.toThrow(/^the tracker is unavailable$/)
    expect(warnings).toEqual(["the tracker's open issues cannot be listed: Error: Jira answered 401 Unauthorized"])
  })

  it('fails the list when the tracker adapter builds no tracker, warning of it', async () => {
    const { actions, warnings } = await actionsWith(JIRA, { createTracker: async () => undefined })

    await expect(actions.trackerIssues?.()).rejects.toThrow(/^the tracker is unavailable$/)
    expect(warnings).toEqual(["the tracker's open issues cannot be listed: Error: the jira tracker cannot be built"])
  })
})
