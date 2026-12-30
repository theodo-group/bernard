import { describe, expect, it } from 'vitest'
import { TicketId } from '#contracts/ids.ts'
import type { DeliveryStep } from '#contracts/step/step.ts'
import { agentStep } from '#contracts-test/agent.ts'
import { DEFAULT_SEGMENTS, MERGE_SEGMENT, READY_FOR_REVIEW_SEGMENT } from './default-segments.ts'
import { endingOf } from './ending.ts'
import {
  DEFAULT_DOWNSTREAM,
  DEFAULT_GRAPH,
  deliveryGraphs,
  downstreamGraph,
  PipelineDefinitionSchema,
  PipelineSchema,
  pipelineProblems,
  ticketLands,
  ticketReportStep,
  upstreamGraph,
} from './pipeline.ts'

type Steps = Record<string, Record<string, unknown>>

const merge = { segment: 'merge', exits: { merged: 'DONE' } }
const ready = { segment: 'ready-for-review', exits: { ready: 'DONE' } }
const report = agentStep({ onPass: 'DONE' })

const FOLLOWS = 'DONE follows a call to the segment "merge", or an agent step named "report"'

const FEATURE_FOLLOWS =
  'DONE follows a call to the segment "merge" or "ready-for-review", or an agent step named "report"'

const REFUSED_READY =
  '"ready-for-review" cannot end a ticket graph: follow it with a gate and "merge", or with "report"'

const parse = (extra: Record<string, unknown>) => PipelineSchema.safeParse(extra)
const graphOf = (steps: Steps, start = Object.keys(steps)[0]) =>
  parse({ delivery: { graphs: { ticket: { start, steps } } } })
const messages = (result: { error?: { issues: { path: PropertyKey[]; message: string }[] } }) =>
  result.error?.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`) ?? []

describe('the ending of a graph', () => {
  it('is merge in the core’s ticket graph, after its code review, and ready-for-review in its downstream', () => {
    const pipeline = PipelineSchema.parse({})
    expect(endingOf(deliveryGraphs(pipeline.delivery).ticket ?? { steps: {} })).toBe('merge')
    expect(endingOf(downstreamGraph(pipeline))).toBe('ready-for-review')
    expect(DEFAULT_GRAPH.steps.merge).toEqual(merge)
    expect(DEFAULT_GRAPH.steps['code-review']).toMatchObject({ onPass: 'merge', onExhausted: 'merge' })
    expect(DEFAULT_DOWNSTREAM.steps['ready-for-review']).toEqual(ready)
  })

  it.each([
    ['merge', merge],
    ['report', report],
  ] as const)('accepts a ticket graph that ends on %s', (name, step) => {
    const parsed = graphOf({ implement: agentStep({ onPass: name }), [name]: step })
    expect(messages(parsed)).toEqual([])
    expect(
      endingOf(deliveryGraphs(parsed.data?.delivery ?? { segments: {}, graphs: {} }).ticket ?? { steps: {} }),
    ).toBe(name)
  })

  it('throws, asking for an ending, on a graph where DONE follows nothing', () => {
    const ticket = deliveryGraphs(PipelineSchema.parse({}).delivery).ticket
    const withoutEnding = Object.entries<DeliveryStep>(ticket?.steps ?? {}).filter(
      ([name]) => !name.startsWith('merge'),
    )
    expect(() => endingOf({ steps: Object.fromEntries<DeliveryStep>(withoutEnding) })).toThrow(
      'the graph has no ending: DONE follows nothing',
    )
  })

  it('accepts a call that does not take the name of its segment', () => {
    expect(messages(graphOf({ implement: agentStep({ onPass: 'land' }), land: merge }))).toEqual([])
  })

  it('refuses a ticket graph that ends on ready-for-review, at the call', () => {
    expect(
      messages(graphOf({ implement: agentStep({ onPass: 'ready-for-review' }), 'ready-for-review': ready })),
    ).toEqual([`delivery.graphs.ticket.steps.ready-for-review.exits: ${REFUSED_READY}`])
  })

  it('refuses a ticket graph that ends on ready-for-review under a call of another name', () => {
    expect(
      messages(
        graphOf({
          implement: agentStep({ onPass: 'publish' }),
          publish: { segment: 'ready-for-review', exits: { ready: 'DONE' } },
        }),
      ),
    ).toEqual([`delivery.graphs.ticket.steps.publish.exits: ${REFUSED_READY}`])
  })

  it('refuses ready-for-review on a branch of a ticket graph whose other branch ends on merge', () => {
    expect(
      messages(
        graphOf({
          implement: agentStep({ onPass: 'merge', onFail: 'ready-for-review' }),
          merge,
          'ready-for-review': ready,
        }),
      ),
    ).toEqual([`delivery.graphs.ticket.steps.ready-for-review.exits: ${REFUSED_READY}`])
  })

  it('accepts ready-for-review, then report, in a ticket graph', () => {
    const parsed = graphOf({
      implement: agentStep({ onPass: 'publish' }),
      publish: { segment: 'ready-for-review', exits: { ready: 'report' } },
      report,
    })
    expect(messages(parsed)).toEqual([])
    expect(
      endingOf(deliveryGraphs(parsed.data?.delivery ?? { segments: {}, graphs: {} }).ticket ?? { steps: {} }),
    ).toBe('report')
  })

  it('accepts merging after a human: ready-for-review, a gate, then merge', () => {
    const steps = {
      implement: agentStep({ onPass: 'publish' }),
      publish: { segment: 'ready-for-review', exits: { ready: 'human-review' } },
      'human-review': { gate: true, onPass: 'merge', onChanges: 'implement' },
      merge,
    }
    expect(messages(graphOf(steps))).toEqual([])
    const { delivery } = PipelineSchema.parse({ delivery: { graphs: { ticket: { start: 'implement', steps } } } })
    expect(ticketLands(delivery, { id: TicketId.parse('01') })).toBe(true)
  })

  it('refuses a step that leads to DONE and is none of the three', () => {
    expect(messages(graphOf({ implement: agentStep({ onPass: 'DONE' }) }))).toEqual([
      `delivery.graphs.ticket.steps.implement.onPass: "implement" leads to DONE but is not an ending: ${FOLLOWS}`,
    ])
  })

  it('refuses a gate before DONE', () => {
    expect(
      messages(graphOf({ implement: agentStep({ onPass: 'review' }), review: { gate: true, onPass: 'DONE' } })),
    ).toEqual([`delivery.graphs.ticket.steps.review.onPass: "review" is a gate before DONE: ${FOLLOWS}`])
  })

  it('ends on report after an agent step named report inside a segment the graph calls', () => {
    const wrapUp = { start: 'report', exits: ['done'], steps: { report: agentStep({ onPass: 'done' }) } }
    const parsed = parse({
      delivery: {
        segments: { 'wrap-up': wrapUp },
        graphs: { ticket: { start: 'close', steps: { close: { segment: 'wrap-up', exits: { done: 'DONE' } } } } },
      },
    })
    expect(messages(parsed)).toEqual([])
    expect(
      endingOf(deliveryGraphs(parsed.data?.delivery ?? { segments: {}, graphs: {} }).ticket ?? { steps: {} }),
    ).toBe('report')
  })

  it.each([
    { title: 'a command named report', steps: { report: { command: 'pnpm report', onPass: 'DONE' } } },
    {
      title: 'a step named pull-request, which is no ending name',
      steps: { 'pull-request': agentStep({ onPass: 'DONE' }) },
    },
    { title: 'a command that leads to DONE', steps: { publish: { command: 'pnpm publish', onPass: 'DONE' } } },
  ])('refuses $title', ({ steps }) => {
    const [name = ''] = Object.keys(steps)
    expect(messages(graphOf(steps))).toEqual([
      `delivery.graphs.ticket.steps.${name}.onPass: "${name}" leads to DONE but is not an ending: ${FOLLOWS}`,
    ])
  })

  it('refuses a report step that reaches DONE when it runs out of tries', () => {
    const parsed = graphOf({
      implement: agentStep({ onPass: 'report' }),
      report: agentStep({ onPass: 'DONE', onExhausted: 'DONE' }),
    })
    expect(messages(parsed)).toEqual([
      'delivery.graphs.ticket.steps.report.onPass: "report" must reach DONE only through onPass: a report that fails or runs out of tries leaves no report for the tickets that depend on it',
    ])
  })

  it('refuses a parallel step that leads to DONE', () => {
    const parsed = graphOf({
      checks: { parallel: ['lint', 'audit'], onPass: 'DONE' },
      lint: agentStep({}),
      audit: agentStep({}),
    })
    expect(messages(parsed)).toEqual([
      `delivery.graphs.ticket.steps.checks.onPass: "checks" leads to DONE but is not an ending: ${FOLLOWS}`,
    ])
  })

  it('refuses a call to a segment that is none of the endings', () => {
    const segments = {
      check: { start: 'lint', exits: ['ok'], steps: { lint: { command: 'pnpm lint', onPass: 'ok' } } },
    }
    const parsed = parse({
      delivery: {
        segments,
        graphs: { ticket: { start: 'check', steps: { check: { segment: 'check', exits: { ok: 'DONE' } } } } },
      },
    })
    expect(messages(parsed)).toEqual([
      `delivery.graphs.ticket.steps.check.exits: "check" leads to DONE but is not an ending: ${FOLLOWS}`,
    ])
  })

  it('refuses a graph that ends on two endings', () => {
    const parsed = graphOf({
      implement: agentStep({ onPass: 'validate' }),
      validate: agentStep({ onPass: 'merge', onFail: 'report' }),
      merge,
      report,
    })
    expect(messages(parsed)).toEqual([
      'delivery.graphs.ticket.steps.report.onPass: "report" ends on "report" but "merge" ends on "merge": a graph has one ending',
    ])
  })

  it('refuses an onExhausted that leaves for DONE from a step that is no ending', () => {
    expect(messages(graphOf({ implement: agentStep({ onPass: 'merge', onExhausted: 'DONE' }), merge }))).toEqual([
      `delivery.graphs.ticket.steps.implement.onExhausted: "implement" leads to DONE but is not an ending: ${FOLLOWS}`,
    ])
  })

  it.each([
    { ending: 'merge', name: 'close', step: merge },
    { ending: 'ready-for-review', name: 'close', step: ready },
    { ending: 'report', name: 'report', step: report },
  ])('accepts a downstream and an upstream that end the feature on $ending', ({ ending, name, step }) => {
    const downstream = parse({
      downstream: { start: 'audit', steps: { audit: agentStep({ onPass: name }), [name]: step } },
    })
    const upstream = parse({
      upstream: { start: 'audit', steps: { audit: agentStep({ onPass: name }), [name]: step } },
    })
    expect([...messages(downstream), ...messages(upstream)]).toEqual([])
    expect(downstream.data && endingOf(downstreamGraph(downstream.data))).toBe(ending)
    expect(upstream.data && endingOf(upstreamGraph(upstream.data))).toBe(ending)
  })

  it('applies to downstream as it does to a ticket graph', () => {
    const downstream = (steps: Steps) => parse({ downstream: { start: Object.keys(steps)[0], steps } })
    expect(messages(downstream({ publish: ready }))).toEqual([])
    expect(messages(downstream({ publish: agentStep({ onPass: 'DONE' }) }))).toEqual([
      `downstream.steps.publish.onPass: "publish" leads to DONE but is not an ending: ${FEATURE_FOLLOWS}`,
    ])
    expect(
      messages(downstream({ implement: agentStep({ onPass: 'review' }), review: { gate: true, onPass: 'DONE' } })),
    ).toContain(`downstream.steps.review.onPass: "review" is a gate before DONE: ${FEATURE_FOLLOWS}`)
  })

  it('applies to an upstream that ends the feature as it does to downstream', () => {
    const upstream = (steps: Steps) => parse({ upstream: { start: Object.keys(steps)[0], steps } })
    expect(messages(upstream({ audit: agentStep({ onPass: 'publish' }), publish: ready }))).toEqual([])
    expect(
      messages(upstream({ audit: agentStep({ onPass: 'publish' }), publish: agentStep({ onPass: 'DONE' }) })),
    ).toEqual([`upstream.steps.publish.onPass: "publish" leads to DONE but is not an ending: ${FEATURE_FOLLOWS}`])
    expect(
      messages(upstream({ audit: agentStep({ onPass: 'review' }), review: { gate: true, onPass: 'DONE' } })),
    ).toEqual([`upstream.steps.review.onPass: "review" is a gate before DONE: ${FEATURE_FOLLOWS}`])
    expect(messages(upstream({ audit: agentStep({ onPass: 'report', onFail: 'land' }), report, land: merge }))).toEqual(
      ['upstream.steps.land.exits: "land" ends on "merge" but "report" ends on "report": a graph has one ending'],
    )
  })

  it('is reported by the definition’s problems for an upstream, so the config load refuses it', () => {
    const definition = PipelineDefinitionSchema.parse({
      upstream: { start: 'audit', steps: { audit: agentStep({ onPass: 'DONE' }) } },
    })
    expect(pipelineProblems(definition, {})).toEqual([
      {
        message: `"audit" leads to DONE but is not an ending: ${FEATURE_FOLLOWS}`,
        path: ['upstream', 'steps', 'audit', 'onPass'],
      },
    ])
  })

  it('is reported by the definition’s problems, so the config load refuses it', () => {
    const definition = PipelineDefinitionSchema.parse({
      downstream: { start: 'publish', steps: { publish: agentStep({ onPass: 'DONE' }) } },
    })
    expect(pipelineProblems(definition, {}).map((problem) => problem.path.join('.'))).toEqual([
      'downstream.steps.publish.onPass',
    ])
  })
})

describe('the downstream of a pipeline', () => {
  it('defaults to sync then ready-for-review, and is a graph with a start', () => {
    const { downstream } = PipelineSchema.parse({})
    expect(downstream).toEqual({ ...DEFAULT_DOWNSTREAM, maxFailures: 2 })
    expect(downstream.start).toBe('sync')
    expect(downstream.steps.sync).toEqual({ segment: 'sync', exits: { synced: 'ready-for-review' } })
  })

  it('requires a start and its steps once written', () => {
    expect(parse({ downstream: {} }).success).toBe(false)
    expect(parse({ downstream: { start: 'ready-for-review' } }).success).toBe(false)
  })

  it('is expanded like a ticket graph, its segment steps under the call', () => {
    const graph = downstreamGraph(PipelineSchema.parse({}))
    expect(graph.start).toBe('sync--pull')
    expect(Object.keys(graph.steps)).toEqual([
      'sync--pull',
      'sync--prepare',
      'ready-for-review--describe',
      'ready-for-review--publish',
      'ready-for-review--ci-fix',
    ])
  })

  it('shares no step id with upstream', () => {
    const upstream = {
      start: 'report',
      steps: { report: agentStep({ onPass: 'tickets' }), tickets: agentStep({ onPass: 'DELIVER' }) },
    }
    expect(messages(parse({ upstream, downstream: { start: 'report', steps: { report } } }))).toEqual([
      'downstream.steps.report: "report" is a step of upstream and of downstream: both run in the feature, step ids are one namespace',
    ])
  })

  it('shares no step id with a ticket graph, and names the segment to call when both end on report', () => {
    const reporting = {
      start: 'analyse',
      steps: { analyse: agentStep({ onPass: 'report' }), report },
    }
    expect(
      messages(
        parse({ downstream: { start: 'report', steps: { report } }, delivery: { graphs: { spike: reporting } } }),
      ),
    ).toEqual([
      'delivery.graphs.spike.steps.report: "report" is a step of downstream and of the delivery graph "spike": step ids are one namespace: when both end on "report", one calls a segment whose step is named "report"',
    ])
  })

  it('shares no step id with a ticket graph through the segment both call', () => {
    const gated = {
      start: 'implement',
      steps: {
        implement: agentStep({ onPass: 'ready-for-review' }),
        'ready-for-review': { segment: 'ready-for-review', exits: { ready: 'human-review' } },
        'human-review': { gate: true, onPass: 'merge' },
        merge,
      },
    }
    expect(messages(parse({ delivery: { graphs: { ticket: gated } } }))).toEqual([
      'delivery.graphs.ticket.steps.ready-for-review: "ready-for-review--describe" is a step of downstream and of the delivery graph "ticket": step ids are one namespace',
      'delivery.graphs.ticket.steps.ready-for-review: "ready-for-review--publish" is a step of downstream and of the delivery graph "ticket": step ids are one namespace',
      'delivery.graphs.ticket.steps.ready-for-review: "ready-for-review--ci-fix" is a step of downstream and of the delivery graph "ticket": step ids are one namespace',
    ])
  })

  it('may share a segment with a ticket graph that calls it under another name', () => {
    const reporting = {
      start: 'implement',
      steps: {
        implement: agentStep({ onPass: 'publish' }),
        publish: { segment: 'ready-for-review', exits: { ready: 'report' } },
        report,
      },
    }
    expect(messages(parse({ delivery: { graphs: { ticket: reporting } } }))).toEqual([])
  })
})

describe('the core segments', () => {
  it('are in every pipeline, and the project replaces one by declaring a segment of the same name', () => {
    expect(Object.keys(PipelineSchema.parse({}).delivery.segments)).toEqual(['merge', 'ready-for-review', 'sync'])
    const own = { start: 'ship', exits: ['ready'], steps: { ship: { command: 'pnpm ship', onPass: 'ready' } } }
    const pipeline = PipelineSchema.parse({ delivery: { segments: { 'ready-for-review': own } } })
    expect(pipeline.delivery.segments['ready-for-review']).toMatchObject(own)
    expect(pipeline.delivery.segments.merge).toEqual(DEFAULT_SEGMENTS.merge)
    expect(Object.keys(downstreamGraph(pipeline).steps)).toContain('ready-for-review--ship')
    expect(Object.keys(downstreamGraph(pipeline).steps)).not.toContain('ready-for-review--describe')
  })

  it('are spread by a project that changes one step, which keeps the others and the routes of the changed one', () => {
    const pipeline = PipelineSchema.parse({
      delivery: {
        segments: {
          merge: {
            ...MERGE_SEGMENT,
            steps: { ...MERGE_SEGMENT.steps, land: { ...MERGE_SEGMENT.steps.land, command: 'pnpm land' } },
          },
        },
      },
    })
    const { merge: landing, 'ready-for-review': reviewing } = pipeline.delivery.segments
    expect(landing?.steps.land).toMatchObject({
      command: 'pnpm land',
      onPass: 'merged',
      onFail: { conflict: 'prepare', uncommitted: 'prepare', 'ci-red': 'ci-fix' },
    })
    expect(landing?.steps.prepare).toEqual(DEFAULT_SEGMENTS.merge?.steps.prepare)
    expect(landing?.steps['ci-fix']).toEqual(DEFAULT_SEGMENTS.merge?.steps['ci-fix'])
    expect(reviewing).toEqual(DEFAULT_SEGMENTS['ready-for-review'])
  })

  it('refuse a spread step that adds a script to the command it keeps, and take one that leaves the command out', () => {
    const { command: _command, ...publish } = READY_FOR_REVIEW_SEGMENT.steps.publish
    const withPublish = (step: Record<string, unknown>) =>
      PipelineSchema.safeParse({
        delivery: {
          segments: {
            'ready-for-review': {
              ...READY_FOR_REVIEW_SEGMENT,
              steps: { ...READY_FOR_REVIEW_SEGMENT.steps, publish: step },
            },
          },
        },
      })
    expect(withPublish({ ...READY_FOR_REVIEW_SEGMENT.steps.publish, script: 'publish.sh' }).success).toBe(false)
    const swapped = withPublish({ ...publish, script: 'publish.sh' })
    expect(swapped.data?.delivery.segments['ready-for-review']?.steps.publish).toMatchObject({
      script: 'publish.sh',
      onPass: 'ready',
      onFail: READY_FOR_REVIEW_SEGMENT.steps.publish.onFail,
    })
  })

  it('route a red CI to ci-fix, and a conflict or uncommitted work back to the skill', () => {
    const { merge: landing, 'ready-for-review': reviewing } = DEFAULT_SEGMENTS
    expect(landing?.steps.land).toMatchObject({
      command: 'bernard merge',
      onPass: 'merged',
      onFail: { conflict: 'prepare', uncommitted: 'prepare', 'ci-red': 'ci-fix' },
    })
    expect(landing?.steps['ci-fix']).toMatchObject({ onPass: 'land' })
    expect(reviewing?.steps.publish).toMatchObject({
      command: 'bernard ready-for-review',
      onPass: 'ready',
      onFail: { conflict: 'describe', uncommitted: 'describe', 'ci-red': 'ci-fix' },
    })
    expect(reviewing?.exits).toEqual(['ready'])
    expect(landing?.exits).toEqual(['merged'])
  })
})

describe('which tickets land', () => {
  const delivery = PipelineSchema.parse({
    delivery: {
      graphs: {
        backend: {
          description: 'the api',
          start: 'implement',
          steps: { implement: agentStep({ onPass: 'merge' }), merge },
        },
        frontend: {
          description: 'the ui',
          start: 'implement',
          steps: {
            implement: agentStep({ onPass: 'publish' }),
            publish: { segment: 'ready-for-review', exits: { ready: 'report' } },
            report,
          },
        },
        spike: {
          description: 'an analysis',
          start: 'analyse',
          steps: { analyse: agentStep({ onPass: 'report' }), report },
        },
      },
    },
  }).delivery
  const lands = (graph: string) => ticketLands(delivery, { id: TicketId.parse('01'), graph })

  it('is derived from the graph the ticket goes through: it lands when the graph ends on merge', () => {
    expect([lands('backend'), lands('frontend'), lands('spike')]).toEqual([true, false, false])
  })

  it('is true for the core’s ticket graph, which ends on merge', () => {
    expect(ticketLands(PipelineSchema.parse({}).delivery, { id: TicketId.parse('01') })).toBe(true)
  })

  it('names the report step of a graph that ends on report, and none for a graph that ends on merge', () => {
    const reportStep = (graph: string) => ticketReportStep(delivery, { id: TicketId.parse('01'), graph })

    expect([reportStep('backend'), reportStep('frontend'), reportStep('spike')]).toEqual([
      undefined,
      'report',
      'report',
    ])
  })

  it('names the report step of a segment the graph calls by its expanded name', () => {
    const wrapUp = { start: 'report', exits: ['done'], steps: { report: agentStep({ onPass: 'done' }) } }
    const called = PipelineSchema.parse({
      delivery: {
        segments: { 'wrap-up': wrapUp },
        graphs: { ticket: { start: 'close', steps: { close: { segment: 'wrap-up', exits: { done: 'DONE' } } } } },
      },
    }).delivery

    expect(ticketReportStep(called, { id: TicketId.parse('01') })).toBe('close--report')
  })
})
