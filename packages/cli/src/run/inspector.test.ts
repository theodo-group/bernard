import type { RunWriter } from '@bernard/telemetry/telemetry'
import type { TraceEntry } from '@bernard/telemetry/trace'
import { aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { assign, createActor, createMachine } from 'xstate'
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
  const actor = createActor(machine, {
    id: 'ticket-01',
    inspect: pipelineInspector(writer, { trace: (event) => traced.push(event), say: () => {}, warn: () => {} }),
  })
  actor.start()
  return { actor, traced }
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
    const inspect = pipelineInspector(writer, { trace: (event) => traced.push(event), say: () => {}, warn: () => {} })

    createActor(createMachine({ context, type: 'parallel' }), { id: 'feature', inspect }).start()

    expect(traced).toEqual([])
  })
})
