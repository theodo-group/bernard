import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import type { NewIssue, Tracker } from '@bernard/contracts/tracker'
import type { RecordLine } from '@bernard/orchestrator/record/layout'
import type { StepOutcome, StepRequest } from '@bernard/orchestrator/step/step'
import { id } from '@bernard/testing/ids'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import type { RecordsPort } from '#cli/records/port.ts'
import { type RunOptions, run } from '#cli/run/run.ts'
import type { Runner } from '#cli/runners/runner.ts'
import { resume } from '#cli/session/resume.ts'
import { type ScratchProject, scratchProject } from '#cli-test/helpers/projects/scratch-project.ts'
import { createJsonlTelemetry } from '#cli-test/helpers/records/telemetry.ts'

const overlay = (trackerConfig: string) => ({
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' }, tracker: ${trackerConfig} },
  defaultPipeline: 'main',
}
`,
  pipelines: `export default { pipelines: {
  main: {
    upstream: { start: 'tickets', steps: { tickets: { prompt: 'tickets', onPass: 'DELIVER' } } },
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } }, delivery: { graphs: { ticket: { start: 'build', steps: { build: { prompt: 'build', onPass: 'pull-request' }, 'pull-request': { prompt: 'pull-request', onPass: 'ticket-report' }, 'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } } } } } },
  },
} }
`,
})

const WITH_CREATE = "{ type: 'jira', statuses: {}, create: { issueType: 'Task' } }"
const WITHOUT_CREATE = "{ type: 'jira', statuses: {} }"

const FEATURE = FeatureName.parse('invoices')

const TICKETS_OUTCOME: StepOutcome = {
  result: 'passed',
  decisions: [],
  tickets: [
    { id: id.FIRST_TICKET, title: 'First slice', dependsOn: [] },
    { id: id.SECOND_TICKET, title: 'Second slice', dependsOn: [id.FIRST_TICKET] },
  ],
}

function memoryRunner({ events = [], held }: { events?: string[]; held?: string } = {}) {
  const requests: StepRequest[] = []
  const records: RecordLine[] = []
  const featureLines: RecordLine[] = []
  const ticketLines = new Map<string, RecordLine[]>()
  const done = () => Promise.resolve()
  const runner: Runner = {
    prepare: done,
    park: done,
    run: async (request) => {
      requests.push(request)
      events.push(`${request.step} ${request.ticket ?? ''}`.trim())
      return { outcome: request.step === 'tickets' ? TICKETS_OUTCOME : { result: 'passed', decisions: [] } }
    },
    rejoin: () => Promise.reject(new Error('nothing to rejoin')),
    release: done,
    releaseFeature: done,
    parkFeature: done,
    readyWorkingCopy: done,
    packFiles: async () => '',
    placeFile: async () => {},
    publishDocuments: done,
    stopAttached: done,
    readTicketFile: async (_feature, ticket) => `# Ticket ${ticket}\n`,
    discard: done,
    restartFeature: done,
    featureSlug: async () => undefined,
  }
  const recordsPort: RecordsPort = {
    append: async (owner, { line }) => {
      records.push(line)
      if (owner.ticket === undefined) {
        featureLines.push(line)
      } else {
        ticketLines.set(owner.ticket, [...(ticketLines.get(owner.ticket) ?? []), line])
      }
    },
    read: async (owner) => {
      if (owner.ticket !== undefined) {
        const lines = ticketLines.get(owner.ticket) ?? []
        return lines.length === 0 ? undefined : lines.map((line) => `${JSON.stringify(line)}\n`).join('')
      }
      const text = [held ?? '', ...featureLines.map((line) => `${JSON.stringify(line)}\n`)].join('')
      return text !== '' ? text : undefined
    },
    tickets: async () => [],
    features: async () => [],
    all: async () => [],
    readAttempt: async (_owner, { step }) => (step === 'tickets' || step.endsWith('report') ? '{}' : ''),
    copyOf: () => undefined,
    clear: done,
    close: done,
    settled: done,
  }
  return { runner, recordsPort, requests, records, featureLines }
}

function trackerDouble({ events = [], refuses = [] }: { events?: string[]; refuses?: string[] } = {}) {
  const created: NewIssue[] = []
  const links: { from: string; to: string }[] = []
  const unused = () => Promise.reject(new Error('not used here'))
  const tracker: Tracker = {
    keyOf: (value) => (/^EXP-\d+$/.test(value) ? value : undefined),
    featureOf: (key) => key.toLowerCase(),
    exists: unused,
    read: unused,
    checkStatuses: async () => undefined,
    open: unused,
    move: async () => undefined,
    create: async (issue) => {
      if (refuses.includes(issue.title)) {
        throw new Error(`Jira refused ${issue.title}`)
      }
      created.push(issue)
      return `EXP-${created.length + 4}`
    },
    link: async (link) => {
      events.push('link')
      if (refuses.includes('link')) {
        throw new Error('link refused')
      }
      links.push(link)
    },
  }
  return { tracker, created, links }
}

async function runWith(
  trackerConfig: string,
  {
    runner,
    recordsPort,
    tracker,
    resuming = false,
  }: { runner: Runner; recordsPort: RecordsPort; tracker: Tracker; resuming?: boolean },
) {
  const scratch = scratchProject(overlay(trackerConfig))
  onTestFinished(() => scratch.remove())
  const log = vi.fn()
  const options: RunOptions = {
    cwd: scratch.cwd,
    feature: FEATURE,
    env: { HOME: scratch.root, CLAUDE_CODE_OAUTH_TOKEN: 'token' },
    adapterEnvs: [],
    createRunner: () => runner,
    createRecords: () => recordsPort,
    createTelemetry: createJsonlTelemetry,
    findStranded: async () => [],
    createTracker: async () => tracker,
    log,
    upstreamDone: false,
    checked: true,
    handoffs: false,
    yes: false,
    resumeFlags: [],
  }
  const report = await (resuming ? resume(options) : run({ ...options, fresh: false }))
  return { report, log, scratch }
}

function traceOf(scratch: ScratchProject): Record<string, unknown>[] {
  const runs = join(scratch.cwd, 'tmp/factory/runs')
  return readdirSync(runs).flatMap((run) =>
    readFileSync(join(runs, run, 'events.jsonl'), 'utf8')
      .split('\n')
      .filter((line) => line !== '')
      .map((line): Record<string, unknown> => JSON.parse(line)),
  )
}

const logged = (log: ReturnType<typeof vi.fn>) => log.mock.calls.map((call) => String(call[0]))

describe('a run that creates the issues of its tickets', { timeout: 60_000 }, () => {
  it('creates an issue per ticket and links them before the tickets start, and the tickets follow their issue in their requests', async () => {
    const events: string[] = []
    const { runner, recordsPort, requests, records } = memoryRunner({ events })
    const { tracker, created, links } = trackerDouble({ events })

    await runWith(WITH_CREATE, { runner, recordsPort, tracker })

    expect(created).toEqual([
      { title: 'First slice', markdown: '# Ticket 01\n' },
      { title: 'Second slice', markdown: '# Ticket 02\n' },
    ])
    expect(links).toEqual([{ from: 'EXP-5', to: 'EXP-6' }])
    expect(records.filter((line) => line.kind === 'tracked')).toMatchObject([
      { ticket: '01', trackerKey: 'EXP-5' },
      { ticket: '02', trackerKey: 'EXP-6' },
    ])
    expect(requests.filter((request) => request.step === 'build').map((request) => request.trackerKey)).toEqual([
      'EXP-5',
      'EXP-6',
    ])
    expect(events.indexOf('link')).toBeGreaterThan(-1)
    expect(events.indexOf('link')).toBeLessThan(events.findIndex((event) => event.startsWith('build')))
    expect(requests.filter((request) => request.step === 'pull-request').map((request) => request.trackerKey)).toEqual([
      'EXP-5',
      'EXP-6',
    ])
  })

  it('goes on to delivery when the tracker refuses the issue of a ticket, and says so in the log and the trace', async () => {
    const { runner, recordsPort, requests } = memoryRunner()
    const { tracker, created, links } = trackerDouble({ refuses: ['Second slice'] })

    const { report, log, scratch } = await runWith(WITH_CREATE, { runner, recordsPort, tracker })

    expect(report.status).toBe('done')
    expect(created).toHaveLength(1)
    expect(links).toEqual([])
    expect(requests.filter((request) => request.step === 'pull-request')).toHaveLength(2)
    expect(traceOf(scratch)).toContainEqual(
      expect.objectContaining({ type: 'tracker.create', ticket: '02', error: 'Jira refused Second slice' }),
    )
    expect(logged(log)).toContainEqual(
      expect.stringContaining('ticket 02: no issue created: Jira refused Second slice'),
    )
  })

  it('goes on to delivery when the tracker refuses a link, and warns in the log and the trace', async () => {
    const { runner, recordsPort, requests } = memoryRunner()
    const { tracker } = trackerDouble({ refuses: ['link'] })

    const { log, scratch } = await runWith(WITH_CREATE, { runner, recordsPort, tracker })

    expect(requests.filter((request) => request.step === 'pull-request')).toHaveLength(2)
    expect(traceOf(scratch)).toContainEqual(
      expect.objectContaining({ type: 'warning', message: expect.stringContaining('EXP-5 blocks EXP-6: not linked') }),
    )
    expect(logged(log)).toContainEqual(expect.stringContaining('EXP-5 blocks EXP-6: not linked: link refused'))
  })

  it('traces and logs each issue it creates, and logs each link it makes', async () => {
    const { runner, recordsPort } = memoryRunner()
    const { tracker } = trackerDouble()

    const { log, scratch } = await runWith(WITH_CREATE, { runner, recordsPort, tracker })

    expect(traceOf(scratch)).toContainEqual(
      expect.objectContaining({ type: 'tracker.create', ticket: '01', trackerKey: 'EXP-5' }),
    )
    expect(logged(log)).toContainEqual(expect.stringContaining('ticket 01: created EXP-5'))
    expect(logged(log)).toContainEqual(expect.stringContaining('EXP-5 blocks EXP-6: linked'))
  })

  it('creates the issues of a resumed feature under the issue it started from', async () => {
    const first = memoryRunner()
    await runWith(WITH_CREATE, {
      runner: first.runner,
      recordsPort: first.recordsPort,
      tracker: trackerDouble().tracker,
    })
    const held = first.featureLines
      .filter((line) => line.kind === 'start' || (line.kind === 'result' && line.step !== 'report'))
      .map((line) => JSON.stringify(line.kind === 'start' ? { ...line, trackerKey: 'EXP-1' } : line))
      .join('\n')
    const { runner, recordsPort, requests } = memoryRunner({ held: `${held}\n` })
    const { tracker, created } = trackerDouble()

    await runWith(WITH_CREATE, { runner, recordsPort, tracker, resuming: true })

    expect(created.map((issue) => issue.parent)).toEqual(['EXP-1', 'EXP-1'])
    expect(requests.filter((request) => request.step === 'build').map((request) => request.trackerKey)).toEqual([
      'EXP-5',
      'EXP-6',
    ])
  })

  it('creates nothing without the create setting, and the tickets run with no key', async () => {
    const { runner, recordsPort, requests, records } = memoryRunner()
    const { tracker, created, links } = trackerDouble()

    await runWith(WITHOUT_CREATE, { runner, recordsPort, tracker })

    expect([created, links]).toEqual([[], []])
    expect(records.filter((line) => line.kind === 'tracked')).toEqual([])
    expect(requests.filter((request) => request.step === 'build')).toHaveLength(2)
    expect(requests.map((request) => request.trackerKey)).toEqual(requests.map(() => undefined))
  })
})
