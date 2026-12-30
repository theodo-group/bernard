import type { TicketId } from '@bernard/contracts/ids'
import type { RunWriter } from '@bernard/telemetry/telemetry'
import type { TraceEntry } from '@bernard/telemetry/trace'
import { aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { assign, createActor, createMachine } from 'xstate'
import type { RunnerEvent } from '#cli/runners/runner.ts'
import { pipelineInspector } from './inspector.ts'

const implement = id.defaultStep('implement')

const writer: RunWriter = {
  run: 'run',
  location: 'here',
  append: () => {},
  machines: () => {},
  snapshot: () => {},
  close: async () => {},
  archive: async () => false,
}

const history: { step: string }[] = []
const context = { feature: id.FEATURE, pipeline: aPipeline(), steps: {}, allowed: [], decisions: [], history }

function ticketRun() {
  const traced: TraceEntry[] = []
  const machine = createMachine({
    context,
    initial: 'graph',
    states: {
      graph: {
        initial: 'implement',
        states: {
          implement: {
            initial: 'running',
            states: {
              running: {
                on: {
                  noop: {},
                  again: {
                    actions: assign({ history: ({ context: { history } }) => [...history, { step: implement }] }),
                  },
                },
              },
            },
          },
        },
      },
    },
  })
  const inspector = pipelineInspector(writer, { trace: (event) => traced.push(event), say: () => {}, warn: () => {} })
  const actor = createActor(machine, { id: 'ticket-01', inspect: inspector.inspect })
  actor.start()
  return { actor, traced, inspector }
}

describe('the states the run inspector traces', () => {
  it('traces the view of an actor with its paths', () => {
    const { traced } = ticketRun()

    expect(traced).toEqual([
      {
        type: 'state',
        actor: 'ticket-01',
        paths: 'implement.running',
        view: { state: 'running', step: 'implement', attempt: 1, crashes: 0 },
      },
    ])
  })

  it('traces again when only the attempt changes', () => {
    const { actor, traced } = ticketRun()

    actor.send({ type: 'again' })

    expect(traced.map((event) => event.type === 'state' && [event.paths, event.view])).toEqual([
      ['implement.running', { state: 'running', step: 'implement', attempt: 1, crashes: 0 }],
      ['implement.running', { state: 'running', step: 'implement', attempt: 2, crashes: 0 }],
    ])
  })

  it('traces once when an event changes neither the paths nor the view', () => {
    const { actor, traced } = ticketRun()

    actor.send({ type: 'noop' })

    expect(traced.map((event) => event.type)).toEqual(['state'])
  })

  it('traces nothing for an actor with no active path', () => {
    const traced: TraceEntry[] = []
    const { inspect } = pipelineInspector(writer, {
      trace: (event) => traced.push(event),
      say: () => {},
      warn: () => {},
    })

    createActor(createMachine({ context, type: 'parallel' }), { id: 'feature', inspect }).start()

    expect(traced).toEqual([])
  })
})

function featureRun() {
  const traced: TraceEntry[] = []
  const machine = createMachine({
    context,
    initial: 'plan',
    states: { plan: { initial: 'running', states: { running: {} } } },
  })
  const inspector = pipelineInspector(writer, { trace: (event) => traced.push(event), say: () => {}, warn: () => {} })
  createActor(machine, { id: 'feature', inspect: inspector.inspect }).start()
  return { traced, inspector }
}

describe('the states the run inspector traces while a workspace queues for a slot', () => {
  function queue(ticket: TicketId | undefined, place: number): RunnerEvent {
    return {
      type: 'environment',
      where: 'invoices',
      action: 'queue',
      ...(ticket === undefined ? {} : { ticket }),
      place,
      of: 2,
    }
  }
  function unqueue(ticket: TicketId | undefined): RunnerEvent {
    return {
      type: 'environment',
      where: 'invoices',
      action: 'unqueue',
      ...(ticket === undefined ? {} : { ticket }),
    }
  }
  const views = (traced: TraceEntry[]) => traced.flatMap((event) => (event.type === 'state' ? [event.view] : []))

  it('traces the ticket queued at its place, then at its new place, then running once it takes its slot', () => {
    const { inspector, traced } = ticketRun()

    inspector.runner(queue(id.FIRST_TICKET, 2))
    inspector.runner(queue(id.FIRST_TICKET, 1))
    inspector.runner(unqueue(id.FIRST_TICKET))

    expect(views(traced)).toEqual([
      { state: 'running', step: 'implement', attempt: 1, crashes: 0 },
      { state: 'queued', step: 'implement', attempt: 1, crashes: 0, place: 2 },
      { state: 'queued', step: 'implement', attempt: 1, crashes: 0, place: 1 },
      { state: 'running', step: 'implement', attempt: 1, crashes: 0 },
    ])
  })

  it('keeps the ticket queued when its machine moves while it waits', () => {
    const { actor, inspector, traced } = ticketRun()
    inspector.runner(queue(id.FIRST_TICKET, 1))

    actor.send({ type: 'noop' })

    expect(views(traced)).toEqual([
      { state: 'running', step: 'implement', attempt: 1, crashes: 0 },
      { state: 'queued', step: 'implement', attempt: 1, crashes: 0, place: 1 },
    ])
  })

  it('traces the ticket running at its retry once it leaves the queue without a slot', () => {
    const { actor, inspector, traced } = ticketRun()
    inspector.runner(queue(id.FIRST_TICKET, 2))
    inspector.runner(unqueue(id.FIRST_TICKET))

    actor.send({ type: 'again' })

    expect(views(traced)).toEqual([
      { state: 'running', step: 'implement', attempt: 1, crashes: 0 },
      { state: 'queued', step: 'implement', attempt: 1, crashes: 0, place: 2 },
      { state: 'running', step: 'implement', attempt: 1, crashes: 0 },
      { state: 'running', step: 'implement', attempt: 2, crashes: 0 },
    ])
  })

  it('traces the feature queued at its place, then running once it leaves the queue', () => {
    const { inspector, traced } = featureRun()

    inspector.runner(queue(undefined, 1))
    inspector.runner(unqueue(undefined))

    expect(views(traced)).toEqual([
      { state: 'running', step: 'plan', attempt: 1, crashes: 0 },
      { state: 'queued', step: 'plan', attempt: 1, crashes: 0, place: 1 },
      { state: 'running', step: 'plan', attempt: 1, crashes: 0 },
    ])
  })

  it('traces nothing for the queue of an actor it has not seen', () => {
    const { inspector, traced } = ticketRun()

    inspector.runner(queue(id.SECOND_TICKET, 1))
    inspector.runner(queue(undefined, 1))

    expect(views(traced)).toEqual([{ state: 'running', step: 'implement', attempt: 1, crashes: 0 }])
  })
})
