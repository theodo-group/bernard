import { ActorId } from '@bernard/contracts/actor-id'
import type { RunWriter } from '@bernard/telemetry/telemetry'
import type { TraceEntry } from '@bernard/telemetry/trace'
import { aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { assign, createActor, createMachine } from 'xstate'
import { pipelineInspector } from './inspector.ts'

const implement = id.defaultStep('implement')

const silentWriter: RunWriter = {
  run: 'run',
  location: 'here',
  append: () => {},
  machines: () => {},
  snapshot: () => {},
  close: async () => {},
  archive: async () => false,
}

const history: { step: string; ticket: string }[] = []
const context = {
  actorId: ActorId.forTicket(id.FEATURE, id.FIRST_TICKET),
  pipeline: aPipeline(),
  steps: {},
  allowed: [],
  decisions: [],
  history,
}

function actorRun(actorId: ActorId = context.actorId) {
  const traced: TraceEntry[] = []
  const snapshots: { actor: string; json: unknown }[] = []
  const writer: RunWriter = {
    ...silentWriter,
    snapshot: (actor, snapshot) => snapshots.push({ actor, json: JSON.parse(JSON.stringify(snapshot)) }),
  }
  const machine = createMachine({
    context: { ...context, actorId },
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
                    actions: assign({
                      history: ({ context: { history } }) => [...history, { step: implement, ticket: id.FIRST_TICKET }],
                    }),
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
    id: actorId.machineId,
    inspect: pipelineInspector(writer, { trace: (event) => traced.push(event), say: () => {}, warn: () => {} }),
  })
  actor.start()
  return { actor, traced, snapshots }
}

describe('the states the run inspector traces', () => {
  it('traces the view of an actor with its paths', () => {
    const { traced } = actorRun()

    expect(traced).toEqual([
      {
        type: 'state',
        actor: 'ticket-01',
        paths: 'implement.running',
        view: { state: 'running', step: 'implement', attempt: 1, crashes: 0 },
      },
    ])
  })

  it('writes the snapshot of an actor with its flat feature and ticket, and without its pipeline', () => {
    const { snapshots } = actorRun()

    expect(snapshots).toEqual([
      {
        actor: 'ticket-01',
        json: {
          status: 'active',
          value: { graph: { implement: 'running' } },
          context: { feature: 'invoices', ticket: '01', steps: {}, allowed: [], decisions: [], history: [] },
        },
      },
    ])
  })

  it("writes the snapshot of the feature's actor with its flat feature, and no ticket", () => {
    const { snapshots } = actorRun(new ActorId(id.FEATURE))

    expect(snapshots).toEqual([
      {
        actor: 'feature',
        json: {
          status: 'active',
          value: { graph: { implement: 'running' } },
          context: { feature: 'invoices', steps: {}, allowed: [], decisions: [], history: [] },
        },
      },
    ])
  })

  it('traces again when only the attempt changes', () => {
    const { actor, traced } = actorRun()

    actor.send({ type: 'again' })

    expect(traced.map((event) => event.type === 'state' && [event.paths, event.view])).toEqual([
      ['implement.running', { state: 'running', step: 'implement', attempt: 1, crashes: 0 }],
      ['implement.running', { state: 'running', step: 'implement', attempt: 2, crashes: 0 }],
    ])
  })

  it('traces once when an event changes neither the paths nor the view', () => {
    const { actor, traced } = actorRun()

    actor.send({ type: 'noop' })

    expect(traced.map((event) => event.type)).toEqual(['state'])
  })

  it('traces nothing for an actor with no active path', () => {
    const traced: TraceEntry[] = []
    const inspect = pipelineInspector(silentWriter, {
      trace: (event) => traced.push(event),
      say: () => {},
      warn: () => {},
    })

    createActor(createMachine({ context, type: 'parallel' }), { id: 'feature', inspect }).start()

    expect(traced).toEqual([])
  })
})
