import { HandoffName, SkillName, type StepId } from '@bernard/contracts/ids'
import type { Effort, ModelTier } from '@bernard/contracts/step'
import { and } from 'xstate'
import type { FailureRouter } from '#orchestrator/failure/routers.ts'
import type { NodeConfig } from '#orchestrator/node.ts'
import { type CommandSource, stepRequest } from './request.ts'
import { stepStateOf } from './state.ts'
import type { StepContext } from './step.ts'

/** A guard implemented in `implementations.ts`, referenced by name. */
interface GuardRef {
  type: string
  params?: Record<string, unknown>
}
export interface Transition {
  target: string
  /** On `onFail`: further guards that must all hold. */
  guards?: GuardRef[]
  reenter?: boolean
  actions?: unknown
  /** The label the diagram shows instead of the event and guard. */
  description?: string
}

export interface RetryFrom {
  at: string
  retrySteps: StepId[]
  routersOf: (target: StepId) => FailureRouter[]
}

function retryFromTransitions(
  { at, retrySteps, routersOf }: RetryFrom,
  { parked }: { parked?: StepId } = {},
): unknown[] {
  return retrySteps.map((target) => ({
    guard: { type: 'retryFrom', params: { step: target } },
    target: `${at}.${target}`,
    reenter: true,
    actions: [
      { type: 'refillFailures', params: parked === undefined ? {} : { step: parked } },
      { type: 'refillFailures', params: { step: target } },
      { type: 'forwardRetryFailure', params: { step: target, routers: routersOf(target) } },
      ...(parked === undefined ? [] : [{ type: 'resetCrashes', params: { step: parked } }]),
      'forgetResume',
      'unpark',
    ],
    description: 'retry from',
  }))
}

/**
 * The state a machine parks in: a retry runs again the step that was parked, `resume`, from scratch. `before`
 * are the actions a retry runs first, and a retry of a step in `parallels` refills the failures of the steps of its
 * lanes and keeps the lanes a block parked.
 */
export function parkedNode(
  steps: StepId[],
  {
    before = [],
    parallels = {},
    retry,
  }: { before?: unknown[]; parallels?: Record<string, StepId[]>; retry?: RetryFrom } = {},
): NodeConfig {
  const keeping = (target: StepId) => {
    const leaves = parallels[target]
    return leaves === undefined
      ? []
      : [...[target, ...leaves].map((step) => ({ type: 'refillFailures', params: { step } })), 'keepLanes']
  }
  return {
    on: {
      retry: [
        ...(retry === undefined ? [] : retryFromTransitions(retry)),
        ...steps.map((target) => ({
          guard: and([{ type: 'retryHere' }, { type: 'resumesAt', params: { step: target } }]),
          target,
          reenter: true,
          actions: [...before, ...keeping(target), 'unpark'],
          description: 'retry',
        })),
      ],
      allow: steps.map((target) => ({
        guard: { type: 'resumesAt', params: { step: target } },
        target,
        reenter: true,
        actions: ['allowPaths', ...before, ...keeping(target), 'unpark'],
        description: 'allow',
      })),
    },
  }
}

const blockTo = (
  action: 'park' | 'parkRunning',
  { step, parkedAt }: { step: StepId; parkedAt: string },
): Transition => ({
  target: parkedAt,
  actions: { type: action, params: { step } },
})

/**
 * Lets a human block the step whatever state it is in, a gate included: the node parks in the machine's `BLOCK`
 * state, with the reason, and a retry runs the step again.
 */
export function blockable(step: StepId, { node, parkedAt }: { node: NodeConfig; parkedAt: string }): NodeConfig {
  const on = typeof node.on === 'object' && node.on !== null ? node.on : {}
  return {
    ...node,
    on: { ...on, block: blockTo('park', { step, parkedAt }) },
  }
}

/** Marks node kinds for the diagram: a step collapses to one box, a gate is drawn as a human wait. */
const STEP_META = { kind: 'step' } as const

/**
 * One step: run it, retry a crashed run, park it on open questions, on failure or on a blocker until a
 * human answers or retries. Leaves through `onPass`, or through `onFail` on a `failed` result.
 */
export function stepNode(options: {
  step: StepId
  skill?: SkillName | undefined
  handoff?: HandoffName | undefined
  model?: ModelTier | undefined
  effort?: Effort | undefined
  /** A command step runs this instead of a skill; its `timeout` defaults to the pipeline's `commandTimeout`. */
  command?: CommandSource
  failureClasses?: string[]
  /** A failed outcome of this class runs the step again on its own, counted against the pipeline's `maxCrashes`. */
  rerunClass?: string
  /** The id-path of the `BLOCK` state a human block parks the step in. */
  parkedAt: string
  /** The id of the lane this step runs in: its parallel step handles the block, and a crash with no retry left fails the lane. */
  lane?: StepId
  laneOf?: StepId
  siblingSteps?: StepId[]
  onPass: Transition
  onFail?: Transition[]
  retry?: RetryFrom
}): NodeConfig {
  const {
    step,
    skill,
    handoff,
    model,
    effort,
    command,
    failureClasses,
    rerunClass,
    parkedAt,
    lane,
    laneOf,
    siblingSteps,
    onPass,
    onFail,
    retry,
  } = options
  const act = (...types: string[]) => types.map((type) => ({ type, params: { step } }))
  const forwardFailure =
    lane === undefined ? act('forwardFailure') : [{ type: 'forwardLaneFailure', params: { step, lane } }]
  const requestOf = (context: StepContext) =>
    stepRequest(context, {
      step,
      work: command ?? {
        skill: skill ?? SkillName.parse(step),
        handoff: handoff ?? HandoffName.parse(step),
        model,
        effort,
      },
      failureClasses,
      lane,
      laneOf,
      siblingSteps,
    })
  const routes = [
    { guard: 'blockedOnQuestions', target: 'awaitingAnswers', actions: act('recordOutcome') },
    { guard: 'resultBlocked', target: 'blocked', actions: act('recordOutcome'), description: 'blocked' },
    ...(rerunClass === undefined
      ? []
      : [
          {
            guard: and([
              { type: 'outcomeFailedAs', params: { failureClass: rerunClass } },
              { type: 'crashesLeft', params: { step } },
            ]),
            target: 'running',
            reenter: true,
            actions: [...act('recordOutcome', 'recordFailure'), ...forwardFailure, ...act('countRerun')],
          },
        ]),
    ...(onFail
      ? []
      : [
          {
            guard: 'resultFailed',
            target: 'failed',
            actions: [...act('recordOutcome', 'recordFailure'), ...forwardFailure],
          },
        ]),
    {
      target: 'completed',
      actions: [
        ...act('recordOutcome', 'logOpenQuestions', 'clearHumanInput'),
        ...(lane === undefined ? ['clearFailuresOnPass'] : [{ type: 'clearLaneFailure', params: { lane } }]),
      ],
    },
  ]
  return {
    meta: { ...STEP_META, step, ...(command !== undefined && { command: true }) },
    initial: 'entering',
    entry: { type: 'enterStep', params: { step } },
    states: {
      entering: {
        always: [{ guard: { type: 'sessionHeld', params: { step } }, target: 'checking' }, { target: 'running' }],
      },
      running: {
        ...(lane === undefined
          ? { on: { block: blockTo('parkRunning', { step, parkedAt }) }, exit: act('countInterrupted') }
          : { exit: act('abortOnBlock') }),
        invoke: {
          id: `run-${step}`,
          src: 'runStep',
          input: ({ context }: { context: StepContext }) => requestOf(context),
          onDone: [{ guard: 'scopePending', target: 'checking', actions: act('holdSession') }, ...routes],
          onError: [
            {
              guard: { type: 'crashesLeft', params: { step } },
              target: 'running',
              reenter: true,
              actions: act('countCrash'),
            },
            lane === undefined
              ? { target: 'failed', actions: act('recordError') }
              : { target: 'completed', actions: act('recordLaneCrash') },
          ],
        },
      },
      checking: {
        ...(lane === undefined
          ? {
              on: { block: { target: parkedAt, actions: act('park', 'markUnverified') } },
              exit: act('countHeldInterrupted'),
            }
          : { exit: act('markUnverifiedOnBlock', 'countHeldInterrupted') }),
        invoke: {
          id: `check-${step}`,
          src: 'checkScope',
          input: ({ context }: { context: StepContext }) => ({
            request: requestOf(context),
            session: stepStateOf(context, step).session,
          }),
          onDone: [{ guard: 'restarts', target: 'running', actions: act('abandonSession') }, ...routes],
          onError: { target: 'blocked', actions: act('recordScopeError') },
        },
      },
      awaitingAnswers: {
        on: {
          'questions.answered': {
            guard: { type: 'answersEveryQuestion', params: { step } },
            target: 'running',
            actions: act('recordAnswers'),
          },
        },
      },
      failed: {
        on: {
          retry: [
            ...(retry === undefined ? [] : retryFromTransitions(retry, { parked: step })),
            { guard: 'retryHere', target: 'running', actions: act('resetCrashes') },
          ],
          ...(lane === undefined && { block: blockTo('park', { step, parkedAt }) }),
          allow: { target: 'running', actions: ['allowPaths', ...act('resetCrashes')] },
        },
      },
      blocked: {
        exit: act('countHeldInterrupted'),
        on: {
          retry: [
            ...(retry === undefined ? [] : retryFromTransitions(retry, { parked: step })),
            { guard: and(['retryHere', { type: 'sessionHeld', params: { step } }]), target: 'checking' },
            { guard: 'retryHere', target: 'running', actions: act('resetCrashes') },
          ],
          allow: [
            { guard: { type: 'sessionHeld', params: { step } }, target: 'checking', actions: 'allowPaths' },
            { target: 'running', actions: ['allowPaths', ...act('resetCrashes')] },
          ],
        },
      },
      completed: { type: 'final' },
    },
    onDone: [
      ...(onFail ?? []).map(({ guards = [], ...rest }) => ({
        ...rest,
        guard: and([{ type: 'stepFailed', params: { step } }, ...guards]),
      })),
      onPass,
    ],
  }
}
