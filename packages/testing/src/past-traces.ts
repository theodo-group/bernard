import { PAST_PIPELINES } from './past-pipelines.ts'

const opensWithRunStart = (version: string) => version === 'v0.1.0' || version === 'v0.1.1'

const at = (second: number) => `2026-11-19T10:00:${String(second).padStart(2, '0')}.000Z`

const opening = (version: string, pipeline: object) => ({
  type: opensWithRunStart(version) ? 'run.start' : 'run.pipeline',
  ...(opensWithRunStart(version) && { feature: '118' }),
  pipelineName: 'default',
  pipeline,
  harness: 'claude-code',
})

const state = (version: string, { actor, paths, view }: { actor: string; paths: string; view: object }) => ({
  type: 'state',
  actor,
  paths,
  ...(version === 'v0.1.4' && { view }),
})

const attempt = (version: string, { step, ticket }: { step: string; ticket?: string }) => {
  const where = ticket === undefined ? '118-plan' : `118-${ticket}`
  const request = {
    feature: '118',
    ...(ticket !== undefined && { ticket }),
    step,
    attempt: 1,
    branch: ticket === undefined ? 'feat/118-invoice-export' : `ticket/118-${ticket}`,
    baseBranch: 'main',
    featureBranch: 'feat/118-invoice-export',
    skill: step,
    handoff: step,
  }
  const start = {
    type: 'step.start',
    where,
    attemptId: `${where}/${step}-1`,
    step,
    ...(ticket !== undefined && { ticket }),
    attempt: 1,
    request,
    ...(!opensWithRunStart(version) && { supervisor: 'none' }),
  }
  return { start, end: { type: 'step.end', where, step, ...(ticket !== undefined && { ticket }), attempt: 1, request } }
}

const passed = (outcome: object = {}) => ({ outcome: { result: 'passed', openQuestions: [], ...outcome } })

const running = (step: string) => ({ state: 'running', step, attempt: 1, crashes: 0 })

function linesOf(version: string, pipeline: object): object[] {
  const plan = attempt(version, { step: 'plan' })
  const tickets = attempt(version, { step: 'tickets' })
  const implement = attempt(version, { step: 'implement', ticket: '01' })
  const refs = [{ id: '01', title: 'Export the invoices', dependsOn: [] }]
  return [
    opening(version, pipeline),
    state(version, { actor: 'feature', paths: 'plan', view: running('plan') }),
    plan.start,
    { ...plan.end, ...passed({ slug: 'invoice-export' }) },
    state(version, { actor: 'feature', paths: 'tickets', view: running('tickets') }),
    tickets.start,
    { ...tickets.end, ...passed({ tickets: refs }) },
    { type: 'tickets', tickets: refs },
    state(version, { actor: 'ticket-01', paths: 'implement', view: running('implement') }),
    implement.start,
    { ...implement.end, ...passed() },
    state(version, { actor: 'ticket-01', paths: 'DONE', view: { state: 'done' } }),
    { type: 'ticket.done', ticket: '01' },
    state(version, { actor: 'feature', paths: 'done', view: { state: 'done' } }),
    { type: 'run.end', status: 'done', waiting: [], done: ['feature', 'ticket-01'] },
  ]
}

export const PAST_TRACES: Record<string, string[]> = Object.fromEntries(
  Object.entries(PAST_PIPELINES).map(([version, pipeline]) => [
    version,
    linesOf(version, pipeline).map((line, index) => JSON.stringify({ at: at(index), ...line })),
  ]),
)
