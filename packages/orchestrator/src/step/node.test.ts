import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/branch-naming'
import { StepId } from '@bernard/contracts/ids'
import { aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { createActor, setup } from 'xstate'
import type { HumanEvent } from '#orchestrator/answer.ts'
import type { MachineTypes } from '#orchestrator/machine-types.ts'
import { stepGuards } from '#orchestrator/step/guards.ts'
import { blockable, parkedNode, type RetryFrom, stepNode } from '#orchestrator/step/node.ts'
import type { StepContext } from '#orchestrator/step/step.ts'

const implement = id.defaultStep('implement')
const validate = id.defaultStep('validate')

const aContext = (override: Partial<StepContext> = {}): StepContext => ({
  feature: id.FEATURE,
  naming: DEFAULT_BRANCH_NAMING,
  pipeline: aPipeline(),
  steps: {},
  allowed: [],
  decisions: [],
  history: [],
  ...override,
})

describe('a parked step', () => {
  it('offers a retry per parked step, that runs the step again after the given actions', () => {
    const node = parkedNode([implement, validate], { before: ['clear'] })

    expect(node).toEqual({
      on: {
        retry: [
          {
            guard: expect.any(Function),
            target: implement,
            reenter: true,
            actions: ['clear', 'unpark'],
            description: 'retry',
          },
          {
            guard: expect.any(Function),
            target: validate,
            reenter: true,
            actions: ['clear', 'unpark'],
            description: 'retry',
          },
        ],
        allow: [
          {
            guard: { type: 'resumesAt', params: { step: implement } },
            target: implement,
            reenter: true,
            actions: ['allowPaths', 'clear', 'unpark'],
            description: 'allow',
          },
          {
            guard: { type: 'resumesAt', params: { step: validate } },
            target: validate,
            reenter: true,
            actions: ['allowPaths', 'clear', 'unpark'],
            description: 'allow',
          },
        ],
      },
    })
  })
})

describe('the retries a parked step takes', () => {
  const { retryHere, retryFrom, resumesAt } = stepGuards
  const parkedTypes: MachineTypes<StepContext, StepContext, Extract<HumanEvent, { type: 'retry' }>> = {}
  const retry: RetryFrom = { at: '#parked', retrySteps: [implement, validate], routersOf: () => [] }
  const parkedWith = (context: StepContext) =>
    createActor(
      setup({ types: parkedTypes, guards: { retryHere, retryFrom, resumesAt } }).createMachine({
        id: 'parked',
        context,
        initial: 'parked',
        states: { parked: parkedNode([implement, validate], { retry }), implement: {}, validate: {} },
      }),
    )
      .start()
      .getSnapshot()

  it('takes a plain retry of the step it resumes at only', () => {
    const snapshot = parkedWith(aContext({ resume: validate }))

    expect(snapshot.can({ type: 'retry' })).toBe(true)
    expect(parkedWith(aContext()).can({ type: 'retry' })).toBe(false)
  })

  it('takes a retry from each step a retry may run from, and from no other', () => {
    const snapshot = parkedWith(aContext({ resume: validate }))

    expect(snapshot.can({ type: 'retry', from: implement })).toBe(true)
    expect(snapshot.can({ type: 'retry', from: validate })).toBe(true)
    expect(snapshot.can({ type: 'retry', from: id.defaultStep('code-review') })).toBe(false)
  })

  it('takes no retry from a step while another step holds a session whose scope check has not run', () => {
    const session = { outcome: { result: 'passed' as const, openQuestions: [] }, checkpoint: 'abc' }
    const snapshot = parkedWith(
      aContext({ resume: validate, steps: { [StepId.parse('review')]: { crashes: 0, session } } }),
    )

    expect(snapshot.can({ type: 'retry', from: implement })).toBe(false)
    expect(snapshot.can({ type: 'retry' })).toBe(true)
  })
})

describe('a step that can block', () => {
  it('adds a block transition to the node and keeps its other transitions', () => {
    const node = blockable(implement, { node: { on: { retry: { target: 'x' } }, entry: 'enter' }, parkedAt: 'BLOCK' })

    expect(node).toEqual({
      entry: 'enter',
      on: {
        retry: { target: 'x' },
        block: { target: 'BLOCK', actions: { type: 'park', params: { step: implement } } },
      },
    })
  })

  it('blocks a node that has no transitions', () => {
    expect(blockable(implement, { node: {}, parkedAt: 'BLOCK' })).toEqual({
      on: { block: { target: 'BLOCK', actions: { type: 'park', params: { step: implement } } } },
    })
  })
})

describe('a step in the pipeline', () => {
  const AgentWork = {
    prompt: { params: { focus: 'tests' } },
    subagents: ['review-tests'],
    handoff: undefined,
    model: undefined,
    effort: undefined,
  }
  const node = (override: Partial<Parameters<typeof stepNode>[0]> = {}) =>
    stepNode({ step: implement, work: AgentWork, parkedAt: 'BLOCK', onPass: { target: 'next' }, ...override })
  const runningInput = (config: ReturnType<typeof stepNode>) => {
    const running = Object.entries(config.states ?? {}).find(([name]) => name === 'running')?.[1]
    const invoke =
      typeof running === 'object' && running !== undefined && 'invoke' in running ? running.invoke : undefined
    if (invoke === undefined || Array.isArray(invoke) || typeof invoke.input !== 'function') {
      throw new Error('the step has no input')
    }
    return invoke.input({ context: aContext() })
  }

  it('is a step box for the diagram, that starts by routing to the check of a held session or to a run', () => {
    expect(node()).toMatchObject({ meta: { kind: 'step', step: implement }, initial: 'entering' })
  })

  it('leaves through onPass only, when no failure route is given', () => {
    expect(node()).toMatchObject({ onDone: [{ target: 'next' }] })
  })

  it('routes a failed result through the failure transitions, before onPass', () => {
    expect(node({ onFail: [{ target: 'back', description: 'again' }] })).toMatchObject({
      onDone: [{ target: 'back', description: 'again', guard: expect.anything() }, { target: 'next' }],
    })
  })

  it('parks a failed result in its own failed state only when no failure route is given', () => {
    const parked = {
      states: {
        running: {
          invoke: {
            onDone: expect.arrayContaining([expect.objectContaining({ guard: 'resultFailed', target: 'failed' })]),
          },
        },
      },
    }
    expect(node()).toMatchObject(parked)
    expect(node({ onFail: [{ target: 'back' }] })).not.toMatchObject(parked)
  })

  it('requests the command of a command step, whose segment-expanded id is no handoff name', () => {
    const digest = StepId.parse('optimise--digest')
    const command = { command: 'bernard optimise digest' }

    expect(runningInput(node({ step: digest, work: command }))).toMatchObject({
      step: digest,
      command: command.command,
    })
  })

  it('requests an agent step with the record of its prompt, the names of its subagents and the handoff of its name', () => {
    expect(runningInput(node())).toMatchObject({
      step: implement,
      prompt: { params: { focus: 'tests' } },
      subagents: ['review-tests'],
      handoff: 'implement',
    })
  })

  it('invokes the shared runStep actor, and parks a block in the machine BLOCK state', () => {
    expect(node()).toMatchObject({
      states: {
        running: {
          invoke: { src: 'runStep', input: expect.any(Function) },
          on: { block: { target: 'BLOCK', actions: { type: 'parkRunning', params: { step: implement } } } },
        },
      },
    })
  })
})
