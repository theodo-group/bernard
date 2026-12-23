import { ActorId } from '@bernard/contracts/actor-id'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { DecisionId, StepId } from '@bernard/contracts/ids'
import { fakeRunner, fakeWorkingCopy } from '@bernard/testing/doubles'
import { aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { createActor, setup, waitFor } from 'xstate'
import type { MachineTypes } from '#orchestrator/graph/machine-types.ts'
import type { HumanEvent } from '#orchestrator/status/answer.ts'
import { isAt } from '#orchestrator/status/status.ts'
import { stepGuards } from '#orchestrator/step/guards.ts'
import { stepImplementations } from '#orchestrator/step/implementations.ts'
import type { StepContext } from '#orchestrator/step/step.ts'
import { blockable, parkedNode, type RetryFrom, stepNode, type Transition } from './node.ts'

const implement = id.defaultStep('implement')
const validate = id.defaultStep('validate')

const aContext = (override: Partial<StepContext> = {}): StepContext => ({
  actorId: new ActorId(id.FEATURE),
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
    const session = { outcome: { result: 'passed' as const, decisions: [] }, checkpoint: 'abc' }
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
      ref: { step: digest },
      command: command.command,
    })
  })

  it('requests an agent step with the record of its prompt, the names of its subagents and the handoff of its name', () => {
    expect(runningInput(node())).toMatchObject({
      ref: { step: implement },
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

describe('the decisions of a step', () => {
  const currency = {
    id: DecisionId.parse('currency'),
    question: 'Which currency do the totals use?',
    choice: 'EUR',
    why: 'The client invoices in euros.',
    options: ['USD'],
  }
  const rounding = {
    id: DecisionId.parse('rounding'),
    question: 'Round each line or the total?',
    choice: 'The total',
    why: 'The spec sums before rounding.',
  }
  const work = { prompt: { params: {} }, subagents: [], handoff: undefined, model: undefined, effort: undefined }
  const types: MachineTypes<StepContext, StepContext, HumanEvent> = {}

  function run(
    script: Parameters<typeof fakeRunner>[0],
    {
      decisions = 'block',
      onFail,
      rerunClass,
      outside,
    }: {
      decisions?: 'block' | 'decide-and-log'
      onFail?: Transition[]
      rerunClass?: string
      outside?: string[]
    } = {},
  ) {
    const pipeline = aPipeline({
      decisions,
      ...(outside !== undefined && { scopes: { implement: { write: ['src/**'] } } }),
    })
    const fake = fakeRunner(script)
    const { calls } = fake
    const runner =
      outside === undefined
        ? fake.runner
        : { ...fake.runner, workingCopy: fakeWorkingCopy({ implement: [outside] }).workingCopy }
    const { actors, guards, actions } = stepImplementations(pipeline, { runner })
    const machine = setup({ types, actors, guards, actions }).createMachine({
      id: 'one-step',
      context: aContext({ pipeline }),
      initial: implement,
      states: {
        [implement]: stepNode({
          step: implement,
          work,
          parkedAt: '#one-step.BLOCK',
          onPass: { target: 'passed' },
          ...(onFail !== undefined && { onFail }),
          ...(rerunClass !== undefined && { rerunClass }),
        }),
        passed: { type: 'final' },
        sentBack: { type: 'final' },
        BLOCK: {},
      },
    })
    const actor = createActor(machine).start()
    const reach = (path: string) => waitFor(actor, (snapshot) => isAt(snapshot, path), { timeout: 2000 })
    return { actor, calls, reach }
  }

  const kept = (decision: typeof currency | typeof rounding) => ({
    step: implement,
    kind: 'agent',
    attempt: 1,
    ...decision,
    status: 'confirmed',
    detail: decision === currency ? 'Which currency do the totals use? EUR' : 'Round each line or the total? The total',
  })

  it('waits for a human on the decisions a step returns under block, and records none yet', async () => {
    const { actor, calls, reach } = run({ implement: [{ decisions: [currency, rounding] }] })

    const waiting = await reach(`${implement}.awaitingAnswers`)

    expect(calls).toHaveLength(1)
    expect(waiting.context.decisions).toEqual([])
    actor.stop()
  })

  it('records the decisions a step returns as taken alone and goes on, under decide-and-log', async () => {
    const { actor, calls, reach } = run({ implement: [{ decisions: [currency] }] }, { decisions: 'decide-and-log' })

    const passed = await reach('passed')

    expect(calls).toHaveLength(1)
    expect(passed.context.decisions).toEqual([
      {
        step: implement,
        kind: 'agent',
        attempt: 1,
        ...currency,
        status: 'taken-alone',
        detail: 'Which currency do the totals use? EUR',
      },
    ])
    actor.stop()
  })

  it('records the decisions of a failed step as taken alone, under decide-and-log', async () => {
    const { actor, reach } = run(
      { implement: [{ result: 'failed', decisions: [rounding] }] },
      { decisions: 'decide-and-log', onFail: [{ target: 'sentBack' }] },
    )

    const sentBack = await reach('sentBack')

    expect(sentBack.context.decisions).toEqual([expect.objectContaining({ id: 'rounding', status: 'taken-alone' })])
    actor.stop()
  })

  it('goes on by onPass, without running the step again, once a human keeps every choice', async () => {
    const { actor, calls, reach } = run({ implement: [{ decisions: [currency, rounding] }] })
    await reach(`${implement}.awaitingAnswers`)

    actor.send({ type: 'decisions.confirmed' })
    const passed = await reach('passed')

    expect(calls).toHaveLength(1)
    expect(passed.context.decisions).toEqual([kept(currency), kept(rounding)])
    actor.stop()
  })

  it('counts answers that each repeat the choice as keeping every choice', async () => {
    const { actor, calls, reach } = run({ implement: [{ decisions: [currency] }] })
    await reach(`${implement}.awaitingAnswers`)

    actor.send({ type: 'decisions.answered', answers: new Map([[currency.id, 'EUR']]) })
    const passed = await reach('passed')

    expect(calls).toHaveLength(1)
    expect(passed.context.decisions).toEqual([kept(currency)])
    actor.stop()
  })

  it('takes the failure route of a failed step whose choices a human kept', async () => {
    const { actor, calls, reach } = run(
      { implement: [{ result: 'failed', failureClass: 'checks-red', decisions: [currency] }] },
      { onFail: [{ target: 'sentBack' }] },
    )
    await reach(`${implement}.awaitingAnswers`)

    actor.send({ type: 'decisions.confirmed' })
    const sentBack = await reach('sentBack')

    expect(calls).toHaveLength(1)
    expect(sentBack.context.steps[implement]?.last).toMatchObject({ result: 'failed', failureClass: 'checks-red' })
    actor.stop()
  })

  it('parks a failed step with no failure route in its failed state, once a human kept its choices', async () => {
    const { actor, calls, reach } = run({ implement: [{ result: 'failed', error: 'red', decisions: [currency] }] })
    await reach(`${implement}.awaitingAnswers`)

    actor.send({ type: 'decisions.confirmed' })
    const failed = await reach(`${implement}.failed`)

    expect(calls).toHaveLength(1)
    expect(failed.context.steps[implement]?.error).toBe('red')
    actor.stop()
  })

  it('runs a failed step of its rerun class again, once a human kept its choices', async () => {
    const { actor, calls, reach } = run(
      { implement: [{ result: 'failed', failureClass: 'flaky', decisions: [currency] }, {}] },
      { rerunClass: 'flaky' },
    )
    await reach(`${implement}.awaitingAnswers`)

    actor.send({ type: 'decisions.confirmed' })
    await reach('passed')

    expect(calls.map(({ ref, answers }) => ({ attempt: ref.attempt, answers }))).toEqual([
      { attempt: 1, answers: undefined },
      { attempt: 2, answers: undefined },
    ])
    actor.stop()
  })

  it('parks a blocked step whose choices a human kept in its blocked state', async () => {
    const { actor, calls, reach } = run({
      implement: [{ result: 'blocked', error: 'no access', decisions: [currency] }],
    })
    await reach(`${implement}.awaitingAnswers`)

    actor.send({ type: 'decisions.confirmed' })
    await reach(`${implement}.blocked`)

    expect(calls).toHaveLength(1)
    actor.stop()
  })

  it("runs the step again with the answers once a human changes a choice, keeping the answer beside the agent's choice", async () => {
    const { actor, calls, reach } = run({ implement: [{ decisions: [currency, rounding] }, {}] })
    await reach(`${implement}.awaitingAnswers`)

    const answers = new Map([
      [currency.id, 'USD'],
      [rounding.id, 'The total'],
    ])
    actor.send({ type: 'decisions.answered', answers })
    const passed = await reach('passed')

    expect(calls[1]).toMatchObject({ ref: { attempt: 2 }, answers })
    expect(passed.context.decisions).toEqual([
      {
        step: implement,
        kind: 'agent',
        attempt: 1,
        ...currency,
        answer: 'USD',
        status: 'changed',
        detail: 'Which currency do the totals use? USD',
      },
      kept(rounding),
    ])
    actor.stop()
  })

  it('takes only answers that name each decision, and no other', async () => {
    const { actor, reach } = run({ implement: [{ decisions: [currency, rounding] }] })
    const waiting = await reach(`${implement}.awaitingAnswers`)

    const answered = (given: Record<string, string>) =>
      waiting.can({
        type: 'decisions.answered',
        answers: new Map(Object.entries(given).map(([decision, text]) => [DecisionId.parse(decision), text])),
      })
    expect(answered({ currency: 'USD' })).toBe(false)
    expect(answered({ currency: 'USD', rounding: 'Each line', vat: 'yes' })).toBe(false)
    expect(answered({ currency: 'USD', rounding: 'Each line' })).toBe(true)
    actor.stop()
  })

  it('goes on after a single run when the step returns no decision', async () => {
    const { actor, calls, reach } = run({ implement: [{}] })

    const passed = await reach('passed')

    expect(calls).toHaveLength(1)
    expect(passed.context.decisions).toEqual([])
    actor.stop()
  })

  it('judges a scope failure before the decisions, then takes the failure route once a human keeps them', async () => {
    const { actor, calls, reach } = run(
      { implement: [{ decisions: [currency] }] },
      { outside: ['README.md'], onFail: [{ target: 'sentBack' }] },
    )

    const waiting = await reach(`${implement}.awaitingAnswers`)
    expect(waiting.context.steps[implement]?.last).toMatchObject({
      result: 'failed',
      failureClass: 'out-of-scope-write',
    })

    actor.send({ type: 'decisions.confirmed' })
    const sentBack = await reach('sentBack')

    expect(calls).toHaveLength(1)
    expect(sentBack.context.decisions).toEqual([kept(currency)])
    actor.stop()
  })

  it('records the decisions of a blocked step as taken alone, under decide-and-log', async () => {
    const { actor, reach } = run(
      { implement: [{ result: 'blocked', decisions: [currency] }] },
      { decisions: 'decide-and-log' },
    )

    const blocked = await reach(`${implement}.blocked`)

    expect(blocked.context.decisions).toEqual([expect.objectContaining({ id: 'currency', status: 'taken-alone' })])
    actor.stop()
  })

  it('records the decisions of a step run again for its rerun class as taken alone, under decide-and-log', async () => {
    const { actor, calls, reach } = run(
      {
        implement: [{ result: 'failed', failureClass: 'flaky', decisions: [currency] }, { decisions: [rounding] }],
      },
      { decisions: 'decide-and-log', rerunClass: 'flaky' },
    )

    const passed = await reach('passed')

    expect(calls).toHaveLength(2)
    expect(passed.context.decisions).toEqual([
      expect.objectContaining({ id: 'currency', attempt: 1, status: 'taken-alone' }),
      expect.objectContaining({ id: 'rounding', attempt: 2, status: 'taken-alone' }),
    ])
    actor.stop()
  })
})
