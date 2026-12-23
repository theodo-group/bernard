import { describe, expect, it } from 'vitest'
import {
  PipelineDefinitionSchema,
  PipelineSchema,
  pipelineProblems,
  upstreamGraph,
} from '#contracts/pipeline/pipeline.ts'
import { agentStep, coreStep, recorded } from './agent.ts'

type Steps = Record<string, Record<string, unknown>>

const tickets = agentStep({ onPass: 'DELIVER' })

const upstreamOf = (steps: Steps, start = Object.keys(steps)[0]) => ({ start, steps })

const parse = (upstream: unknown, extra: Record<string, unknown> = {}) =>
  PipelineSchema.safeParse({ upstream, ...extra })

const messages = (result: { error?: { issues: { path: PropertyKey[]; message: string }[] } }) =>
  result.error?.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`)

const FOLLOWS = 'DONE follows a call to the segment "merge" or "ready-for-review", or an agent step named "report"'

const review = { start: 'review', exits: ['done'], steps: { review: agentStep({ onPass: 'done' }) } }

describe('the upstream graph of a pipeline', () => {
  it('defaults to the tickets step alone, with a budget of 2', () => {
    expect(recorded(PipelineSchema.parse({}).upstream)).toEqual({
      start: 'tickets',
      maxFailures: 2,
      steps: { tickets: coreStep({ onPass: 'DELIVER', onExhausted: 'BLOCK' }) },
    })
  })

  it('takes the steps of a delivery graph, an interactive step and a segment call', () => {
    const result = parse(
      upstreamOf({
        scan: { command: 'pnpm scan', timeout: '1h', onPass: 'draft' },
        draft: agentStep({ model: 'deep', onPass: 'draft-review', onFail: { 'ci-red': 'scan' } }),
        'draft-review': { gate: true, onPass: 'plan', onChanges: 'draft' },
        plan: {
          interactive: true,
          prompt: 'Plan the feature.',
          description: 'Plans the feature.',
          onPass: 'check',
          onFail: 'scan',
          maxFailures: 1,
        },
        check: { segment: 'review', exits: { done: 'tickets' } },
        tickets: { script: 'split.sh', onPass: 'DELIVER' },
      }),
      { delivery: { segments: { review } } },
    )
    expect(messages(result)).toBeUndefined()
  })

  it('takes a description and its own failure budget', () => {
    const result = parse({ description: 'Analysis first.', maxFailures: 5, ...upstreamOf({ tickets }) })
    expect(result.data?.upstream).toMatchObject({ description: 'Analysis first.', maxFailures: 5 })
  })

  it('refuses the list shape, and a step kind of no schema', () => {
    expect(messages(parse([{ id: 'plan', mode: 'auto' }]))).toEqual([
      'upstream: Invalid input: expected object, received array',
    ])
    expect(messages(parse(upstreamOf({ tickets, plan: { mode: 'auto', onPass: 'tickets' } }, 'plan')))).toEqual([
      'upstream.steps.plan: Invalid input',
    ])
  })

  it('refuses a segment call to a segment no one declares', () => {
    const steps = { check: { segment: 'review', exits: { done: 'tickets' } }, tickets }
    expect(messages(parse(upstreamOf(steps)))).toEqual(['upstream.steps.check.segment: "review" is not a segment'])
  })
})

describe('an interactive step', () => {
  const plan = (step: Record<string, unknown>) =>
    parse(
      upstreamOf({
        plan: {
          interactive: true,
          prompt: 'Plan the feature.',
          description: 'Plans the feature.',
          onPass: 'tickets',
          ...step,
        },
        tickets,
      }),
    )

  it('takes the routing fields beside its prompt and description', () => {
    expect(plan({ onFail: 'plan', onExhausted: 'BLOCK', maxFailures: 0 }).data?.upstream.steps.plan).toMatchObject({
      interactive: true,
      description: 'Plans the feature.',
      maxFailures: 0,
    })
  })

  it.each([
    { field: 'model', value: 'deep', reason: 'takes no model' },
    { field: 'effort', value: 'high', reason: 'takes no effort' },
    { field: 'handoff', value: 'validate', reason: 'hands off nothing to check' },
  ])('refuses $field at its path', ({ field, value, reason }) => {
    expect(messages(plan({ [field]: value }))).toEqual([
      `upstream.steps.plan.${field}: an interactive step runs in the human's own harness: it ${reason}`,
    ])
  })
})

describe('the terminals of an upstream graph', () => {
  const merge = { segment: 'merge', exits: { merged: 'DONE' } }
  const ready = { segment: 'ready-for-review', exits: { ready: 'DONE' } }
  const report = agentStep({ onPass: 'DONE' })

  it('loads an upstream with no tickets step that audits, waits for a human, then reports', () => {
    const steps = {
      audit: agentStep({ onPass: 'audit-review' }),
      'audit-review': { gate: true, onPass: 'report', onChanges: 'audit' },
      report,
    }
    const result = parse(upstreamOf(steps))
    expect(messages(result)).toBeUndefined()
    expect(result.data?.upstream.steps.report).toMatchObject({ onPass: 'DONE', onExhausted: 'BLOCK' })
  })

  it.each([
    ['merge', merge],
    ['ready-for-review', ready],
  ])('loads an upstream with no tickets step that ends on a call to %s, its exit wired to DONE', (_, call) => {
    expect(messages(parse(upstreamOf({ audit: agentStep({ onPass: 'end' }), end: call })))).toBeUndefined()
  })

  it('loads an upstream with no tickets step whose report step leaves for DONE on exhaustion', () => {
    const steps = { audit: agentStep({ onPass: 'report' }), report: agentStep({ onPass: 'DONE', onExhausted: 'DONE' }) }
    expect(messages(parse(upstreamOf(steps)))).toBeUndefined()
  })

  it('loads an upstream with a tickets step whose scope check ends the feature on pass', () => {
    const steps = { report: agentStep({ onPass: 'DONE', onFail: 'tickets' }), tickets }
    expect(messages(parse(upstreamOf(steps)))).toBeUndefined()
  })

  it('loads an upstream with a tickets step whose scope check ends the feature on exhaustion', () => {
    const steps = { report: agentStep({ onPass: 'tickets', onExhausted: 'DONE' }), tickets }
    expect(messages(parse(upstreamOf(steps)))).toBeUndefined()
  })

  it('refuses a step that leads to DONE and is no ending, at its path', () => {
    expect(messages(parse(upstreamOf({ audit: agentStep({ onPass: 'DONE' }) })))).toEqual([
      `upstream.steps.audit.onPass: "audit" leads to DONE but is not an ending: ${FOLLOWS}`,
    ])
  })

  it('refuses an onExhausted that leaves for DONE from a step that is no ending, beside a tickets step', () => {
    const result = parse(upstreamOf({ plan: agentStep({ onPass: 'tickets', onExhausted: 'DONE' }), tickets }))
    expect(messages(result)).toEqual([
      `upstream.steps.plan.onExhausted: "plan" leads to DONE but is not an ending: ${FOLLOWS}`,
    ])
  })

  it('refuses a gate before DONE, at its path', () => {
    const steps = { audit: agentStep({ onPass: 'audit-review' }), 'audit-review': { gate: true, onPass: 'DONE' } }
    expect(messages(parse(upstreamOf(steps)))).toEqual([
      `upstream.steps.audit-review.onPass: "audit-review" is a gate before DONE: ${FOLLOWS}`,
    ])
  })

  it('refuses an upstream that ends on two endings', () => {
    const steps = { audit: agentStep({ onPass: 'report', onFail: 'land' }), report, land: merge }
    expect(messages(parse(upstreamOf(steps)))).toEqual([
      'upstream.steps.land.exits: "land" ends on "merge" but "report" ends on "report": a graph has one ending',
    ])
  })

  it('takes BLOCK as onExhausted', () => {
    expect(parse(upstreamOf({ plan: agentStep({ onPass: 'tickets', onExhausted: 'BLOCK' }), tickets })).success).toBe(
      true,
    )
  })

  it('refuses DELIVER in a delivery graph', () => {
    const result = parse(upstreamOf({ tickets }), {
      delivery: { graphs: { ticket: { start: 'implement', steps: { implement: agentStep({ onPass: 'DELIVER' }) } } } },
    })
    expect(messages(result)).toEqual([
      'delivery.graphs.ticket.steps.implement.onPass: DELIVER leaves an upstream graph: a delivery graph ends at DONE',
    ])
  })
})

describe('the tickets step of an upstream graph', () => {
  const MustDeliver = 'the "tickets" step must go to DELIVER on pass: the delivery starts from its output'

  it('is required when no step reaches DONE', () => {
    expect(messages(parse(upstreamOf({ plan: agentStep({ onPass: 'DELIVER' }) })))).toEqual([
      'upstream.steps: an upstream with no "tickets" step must end the feature: a step reaches DONE',
      'upstream.steps.plan.onPass: only the "tickets" step reaches DELIVER, by its onPass',
    ])
  })

  it('is required when no step reaches DONE, though a step leaves on exhaustion', () => {
    const steps = {
      audit: agentStep({ onPass: 'review', onExhausted: 'BLOCK' }),
      review: { gate: true, onPass: 'audit' },
    }
    expect(messages(PipelineDefinitionSchema.safeParse({ upstream: upstreamOf(steps) }))).toEqual([
      'upstream.steps: an upstream with no "tickets" step must end the feature: a step reaches DONE',
    ])
  })

  it('is optional when a call exit reaches DONE', () => {
    const steps = {
      audit: agentStep({ onPass: 'end' }),
      end: { segment: 'ready-for-review', exits: { ready: 'DONE' } },
    }
    expect(messages(PipelineDefinitionSchema.safeParse({ upstream: upstreamOf(steps) }))).toBeUndefined()
  })

  it('must reach DELIVER', () => {
    const steps = { tickets: agentStep({ onPass: 'after' }), after: agentStep({ onPass: 'DELIVER' }) }
    expect(messages(parse(upstreamOf(steps)))).toEqual([
      `upstream.steps.tickets.onPass: ${MustDeliver}`,
      'upstream.steps.after.onPass: only the "tickets" step reaches DELIVER, by its onPass',
    ])
  })

  it.each([
    ['onPass', { plan: agentStep({ onPass: 'DELIVER', onFail: 'tickets' }) }],
    ['onExhausted', { plan: agentStep({ onPass: 'tickets', onExhausted: 'DELIVER' }) }],
  ])('is the only step to reach DELIVER, by %s', (field, steps) => {
    expect(messages(parse(upstreamOf({ ...steps, tickets })))).toEqual([
      `upstream.steps.plan.${field}: only the "tickets" step reaches DELIVER, by its onPass`,
    ])
  })

  it('does not reach DELIVER on exhaustion', () => {
    expect(messages(parse(upstreamOf({ tickets: { ...tickets, onExhausted: 'DELIVER' } })))).toEqual([
      'upstream.steps.tickets.onExhausted: only the "tickets" step reaches DELIVER, by its onPass',
    ])
  })

  it('is not reached by DELIVER from a gate or a call exit', () => {
    const steps = {
      first: agentStep({ onPass: 'gate', onFail: { red: 'check', blue: 'tickets' } }),
      gate: { gate: true, onPass: 'DELIVER' },
      check: { segment: 'review', exits: { done: 'DELIVER' } },
      tickets,
    }
    expect(messages(parse(upstreamOf(steps), { delivery: { segments: { review } } }))).toEqual([
      'upstream.steps.gate.onPass: only the "tickets" step reaches DELIVER, by its onPass',
      'upstream.steps.check.exits.done: only the "tickets" step reaches DELIVER, by its onPass',
    ])
  })

  it('accepts a skill, a model and the tickets handoff, and routes the invalid-tickets failure', () => {
    const steps = {
      tickets: agentStep({
        model: 'deep',
        handoff: 'tickets',
        onPass: 'DELIVER',
        onFail: { 'invalid-tickets': 'tickets' },
      }),
    }
    expect(messages(parse(upstreamOf(steps)))).toBeUndefined()
  })

  it.each([
    ['a command', { command: 'pnpm split', onPass: 'DELIVER' }],
    ['a script', { script: 'split.sh', timeout: '1h', onPass: 'DELIVER' }],
  ])('accepts %s', (_, step) => {
    expect(
      parse(upstreamOf({ plan: agentStep({ onPass: 'tickets' }), tickets: step })).data?.upstream.steps.tickets,
    ).toEqual({
      ...step,
      onExhausted: 'BLOCK',
    })
  })

  it('refuses a handoff other than tickets', () => {
    expect(messages(parse(upstreamOf({ tickets: { ...tickets, handoff: 'validate' } })))).toEqual([
      'upstream.steps.tickets.handoff: the "tickets" step hands off "tickets": the run reads the tickets from that handoff',
    ])
  })

  it.each([
    {
      kind: 'a gate',
      step: { gate: true, onPass: 'DELIVER' },
      field: 'gate',
      reason: 'cannot be a gate: it runs a skill, a command or a script',
    },
    {
      kind: 'interactive',
      step: { interactive: true, prompt: 'Plan the feature.', description: 'Plans the feature.', onPass: 'DELIVER' },
      field: 'interactive',
      reason: 'cannot be interactive: the plan was approved before it',
    },
    {
      kind: 'a segment call',
      step: { segment: 'review', exits: { done: 'DELIVER' } },
      field: 'segment',
      reason: 'cannot call a segment: the delivery starts from its output',
    },
    {
      kind: 'a parallel step',
      step: { parallel: ['a', 'b'], onPass: 'DELIVER' },
      field: 'parallel',
      reason: 'cannot be a parallel step: it writes the tickets itself',
    },
  ])('refuses $kind', ({ step, field, reason }) => {
    const result = parse(upstreamOf({ tickets: step, a: agentStep({}), b: agentStep({}) }, 'tickets'), {
      delivery: { segments: { review } },
    })
    expect(messages(result)).toContain(`upstream.steps.tickets.${field}: the "tickets" step ${reason}`)
  })

  it('refuses a lane', () => {
    const steps = { checks: { parallel: ['tickets', 'other'], onPass: 'tickets' }, tickets, other: agentStep({}) }
    expect(messages(parse(upstreamOf(steps)))).toContain(
      'upstream.steps.checks.parallel.0: the "tickets" step cannot be a lane: it is a step of the upstream graph itself',
    )
  })

  it('refuses an interactive step as a lane', () => {
    const steps = {
      checks: { parallel: ['plan', 'lint'], onPass: 'tickets' },
      plan: { interactive: true, prompt: 'Plan the feature.', description: 'Plans the feature.' },
      lint: agentStep({}),
      tickets,
    }
    expect(messages(parse(upstreamOf(steps)))).toEqual([
      'upstream.steps.checks.parallel.0: "plan" cannot be a lane: an interactive step waits for the human, so it takes its own onPass',
    ])
  })

  it('keeps a segment’s own tickets step apart from the tickets step, under the id of its call', () => {
    const steps = { check: { segment: 'tickets-inside', exits: { done: 'tickets' } }, tickets }
    const segment = { start: 'tickets', exits: ['done'], steps: { tickets: agentStep({ onPass: 'done' }) } }
    const result = parse(upstreamOf(steps), { delivery: { segments: { 'tickets-inside': segment } } })
    expect(messages(result)).toBeUndefined()
    expect(Object.keys(upstreamGraph(result.data ?? PipelineSchema.parse({})).steps)).toEqual([
      'check--tickets',
      'tickets',
    ])
  })
})

describe('the graph checks of an upstream graph', () => {
  const definition = (steps: Steps, extra: Record<string, unknown> = {}) =>
    PipelineDefinitionSchema.parse({ upstream: upstreamOf(steps), ...extra })
  const problems = (steps: Steps, extra: Record<string, unknown> = {}) =>
    pipelineProblems(definition(steps, extra), {}).map((problem) => `${problem.path.join('.')}: ${problem.message}`)

  it('has none for a valid graph', () => {
    expect(problems({ plan: agentStep({ onPass: 'tickets' }), tickets })).toEqual([])
  })

  it('names a target that is not a step, at its path', () => {
    expect(problems({ plan: agentStep({ onPass: 'nowhere' }), tickets })).toEqual([
      'upstream.steps.plan.onPass: "nowhere" is not a step',
    ])
    expect(problems({ plan: agentStep({ onPass: 'tickets', onFail: { 'ci-red': 'nowhere' } }), tickets })).toEqual([
      'upstream.steps.plan.onFail.ci-red: "nowhere" is not a step',
    ])
  })

  it('names a start that is not a step, or a gate', () => {
    expect(
      pipelineProblems(PipelineDefinitionSchema.parse({ upstream: { start: 'nowhere', steps: { tickets } } }), {}),
    ).toEqual([{ message: '"nowhere" is not a step', path: ['upstream', 'start'] }])
    expect(problems({ review: { gate: true, onPass: 'tickets' }, tickets })).toEqual([
      'upstream.start: the graph cannot start at a gate',
    ])
  })

  it('names a step that start never reaches', () => {
    expect(
      problems({ plan: agentStep({ onPass: 'tickets' }), tickets, lost: agentStep({ onPass: 'tickets' }) }),
    ).toEqual(['upstream.steps.lost: "lost" is unreachable from start'])
  })

  it('names a step whose onPass edges loop', () => {
    expect(
      problems({ first: agentStep({ onPass: 'second' }), second: agentStep({ onPass: 'first' }), tickets }),
    ).toEqual([
      'upstream.steps.first: "first" never reaches DELIVER or DONE: its onPass edges loop',
      'upstream.steps.second: "second" never reaches DELIVER or DONE: its onPass edges loop',
    ])
  })

  it('checks the calls and the lanes', () => {
    expect(problems({ check: { segment: 'review', exits: { done: 'tickets' } }, tickets })).toEqual([
      'upstream.steps.check.segment: "review" is not a segment',
    ])
    expect(
      problems({
        checks: { parallel: ['a', 'b'], onPass: 'tickets' },
        a: agentStep({ onPass: 'tickets' }),
        b: agentStep({}),
        tickets,
      }),
    ).toEqual(['upstream.steps.a.onPass: "a" is a lane: it takes no onPass, its parallel step routes'])
  })

  it('names the lanes whose write scopes overlap, under upstream', () => {
    const steps = { checks: { parallel: ['a', 'b'], onPass: 'tickets' }, a: agentStep({}), b: agentStep({}), tickets }
    const scopes = { a: { write: ['src/**'] }, b: { write: ['src/x/**'] } }
    expect(problems(steps, { scopes })).toEqual([
      'upstream.steps.checks.parallel: the write scopes of the lanes "a" and "b" overlap: "src/**" and "src/x/**"',
    ])
  })

  it('expands a segment call, and wires its exit to a step of the graph', () => {
    const steps = { check: { segment: 'review', exits: { done: 'tickets' } }, tickets }
    const pipeline = PipelineSchema.parse({ upstream: upstreamOf(steps), delivery: { segments: { review } } })
    expect(upstreamGraph(pipeline)).toMatchObject({
      start: 'check--review',
      steps: { 'check--review': agentStep({ onPass: 'tickets' }), tickets: agentStep({ onPass: 'DELIVER' }) },
      origins: { 'check--review': { call: 'check', segment: 'review' } },
    })
  })

  it('keeps one namespace of step ids across upstream and delivery', () => {
    const delivery = { graphs: { ticket: { start: 'report', steps: { report: agentStep({ onPass: 'DONE' }) } } } }
    expect(problems({ report: agentStep({ onPass: 'tickets' }), tickets }, { delivery })).toEqual([
      'upstream.steps.report: "report" is a step of upstream and of the delivery graph "ticket": step ids are one namespace',
    ])
    expect(messages(parse(upstreamOf({ report: agentStep({ onPass: 'tickets' }), tickets }), { delivery }))).toEqual([
      'upstream.steps.report: "report" is a step of upstream and of the delivery graph "ticket": step ids are one namespace',
    ])
  })

  it('names a step of a segment call at the call, when the delivery graph calls the same segment under the same id', () => {
    const delivery = {
      segments: { review },
      graphs: {
        ticket: {
          start: 'check',
          steps: { check: { segment: 'review', exits: { done: 'report' } }, report: agentStep({ onPass: 'DONE' }) },
        },
      },
    }
    const steps = { check: { segment: 'review', exits: { done: 'tickets' } }, tickets }
    expect(messages(parse(upstreamOf(steps), { delivery }))).toEqual([
      'upstream.steps.check: "check--review" is a step of upstream and of the delivery graph "ticket": step ids are one namespace',
    ])
  })
})
