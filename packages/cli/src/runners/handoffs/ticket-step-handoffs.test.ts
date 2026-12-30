import { ActorId } from '@bernard/contracts/actor-id'
import { HandoffName, StepId } from '@bernard/contracts/ids'
import type { StepRequest } from '@bernard/orchestrator/step/step'
import { id } from '@bernard/testing/ids'
import { anAttemptRef, aStepRequest } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import type { RecordReads } from '#cli/records/port.ts'
import type { Runner } from '#cli/runners/runner.ts'
import { withTicketStepHandoffs } from './ticket-step-handoffs.ts'

const unused = () => Promise.reject(new Error('not used here'))

const line = (step: string, { attempt, result = 'passed' }: { attempt: number; result?: 'passed' | 'failed' }) =>
  JSON.stringify({ kind: 'result', step, attempt, outcome: { result, decisions: [] } })

const FEATURE_LOG = [
  JSON.stringify({ kind: 'start', name: 'default', pipeline: {} }),
  JSON.stringify({
    kind: 'result',
    step: 'tickets',
    attempt: 1,
    outcome: { result: 'passed', decisions: [], tickets: [{ id: id.FIRST_TICKET, dependsOn: [] }] },
  }),
].join('\n')

const TICKET_LOG = [
  line('screenshots', { attempt: 1 }),
  JSON.stringify({ kind: 'event', event: { type: 'fresh' } }),
  line('code-review', { attempt: 1, result: 'failed' }),
  line('apply-review', { attempt: 1 }),
  line('code-review', { attempt: 2 }),
  JSON.stringify({ kind: 'crash', step: 'code-review', attempt: 3, error: 'killed' }),
  line('screenshots', { attempt: 2 }),
  line('lint', { attempt: 1 }),
].join('\n')

const HANDOFFS: Record<string, string> = {
  'code-review-1': '{"findings":["old"]}\n',
  'apply-review-1': '{"verdicts":[]}\n',
  'code-review-2': '{"findings":["left"]}\n',
  'screenshots-1': '{"files":["01/discarded.png"]}\n',
  'screenshots-2': '{"branch":"assets/invoices","files":["01/home.png"]}\n',
}

const reader: Pick<RecordReads, 'read' | 'readAttempt'> = {
  read: async ({ ticket }) => (ticket === undefined ? FEATURE_LOG : TICKET_LOG),
  readAttempt: async ({ step, attempt }) => HANDOFFS[`${step}-${attempt}`] ?? '',
}

function recordingRunner() {
  const ran: StepRequest[] = []
  const log: string[] = []
  const placed: Record<string, string> = {}
  const step: Runner['run'] = async (request) => {
    ran.push(request)
    log.push('step')
    return { outcome: { result: 'passed', decisions: [] } }
  }
  const runner: Runner = {
    run: step,
    rejoin: step,
    placeFile: async (_owner, { path, content }) => {
      placed[path] = content
      log.push('place')
    },
    prepare: unused,
    release: unused,
    park: unused,
    releaseFeature: unused,
    parkFeature: unused,
    packFiles: unused,
    publishDocuments: unused,
    readyWorkingCopy: unused,
    stopAttached: unused,
    readTicketFile: unused,
    discard: unused,
    restartFeature: unused,
    featureSlug: unused,
  }
  return { runner, ran, log, placed }
}

const describeRef = { step: StepId.parse('ready-for-review--describe') }
const handoff = HandoffName.parse('describe')
const actorId = new ActorId(id.FEATURE)
const describeFeature = aStepRequest({ ref: anAttemptRef({ ...describeRef, actorId }), handoff })
const DIR = 'docs/features/invoices/.pipeline/01'

describe('the describe step of a feature given the handoffs of its tickets', () => {
  it('gets the handoffs since the ticket last started in run order, placed before it runs, and the path of a missing one', async () => {
    const { runner, ran, log, placed } = recordingRunner()

    await withTicketStepHandoffs(runner, { features: 'docs/features', records: reader }).run(describeFeature)

    expect(placed).toEqual({
      [`${DIR}/code-review-1/handoff.json`]: HANDOFFS['code-review-1'],
      [`${DIR}/apply-review-1/handoff.json`]: HANDOFFS['apply-review-1'],
      [`${DIR}/code-review-2/handoff.json`]: HANDOFFS['code-review-2'],
      [`${DIR}/screenshots-2/handoff.json`]: HANDOFFS['screenshots-2'],
    })
    expect(ran).toEqual([
      {
        ...describeFeature,
        ticketStepHandoffs: ['code-review-1', 'apply-review-1', 'code-review-2', 'screenshots-2', 'lint-1'].map(
          (attempt) => `${DIR}/${attempt}/handoff.json`,
        ),
      },
    ])
    expect(log).toEqual(['place', 'place', 'place', 'place', 'step'])
  })

  it('is rejoined with no read of the records', async () => {
    const { runner, ran } = recordingRunner()

    await withTicketStepHandoffs(runner, {
      features: 'docs/features',
      records: { read: unused, readAttempt: unused },
    }).rejoin(describeFeature)

    expect(ran).toEqual([describeFeature])
  })

  const planFeature = aStepRequest({ ref: anAttemptRef({ actorId, step: StepId.parse('plan') }) })
  it.each([
    { what: 'the describe step of a ticket', request: aStepRequest({ ref: anAttemptRef(describeRef), handoff }) },
    { what: 'another step of the feature', request: planFeature },
  ])('leaves $what untouched', async ({ request }) => {
    const { runner, ran, placed } = recordingRunner()

    await withTicketStepHandoffs(runner, { features: 'docs/features', records: reader }).run(request)

    expect(ran).toEqual([request])
    expect(placed).toEqual({})
  })
})
