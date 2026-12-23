import { DEFAULT_GRAPH, deliveryGraphs, type Pipeline } from '@bernard/contracts/pipeline/pipeline'
import { fakeRunner } from '@bernard/testing/doubles'
import { aPipeline, MERGED_DELIVERY, REVIEWED_UPSTREAM } from '@bernard/testing/feature'
import { describe, expect, it } from 'vitest'
import { createFeatureMachine } from '#orchestrator/feature/feature.ts'
import { createTicketMachine, graphState } from '#orchestrator/ticket/ticket.ts'
import { toMermaid } from './mermaid.ts'

const ticketMachine = (pipeline: Pipeline) =>
  createTicketMachine(pipeline, { graphs: deliveryGraphs(pipeline.delivery) })

describe('the diagram of a pipeline', () => {
  it('draws the machine, steps collapsed, gates highlighted', () => {
    const diagram = toMermaid(createFeatureMachine(aPipeline({ upstream: REVIEWED_UPSTREAM })))
    expect(diagram).toContain('state "spec" as feature_spec')
    expect(diagram).toContain('feature_spec_review --> feature_spec : gate.changesRequested')
    expect(diagram).toContain('feature_spec --> feature_spec_review : passed')
    expect(diagram).not.toContain('feature_spec_running')
    expect(diagram).toMatch(/class .*feature_spec_review.* human/)
  })

  it('draws an upstream that ends the feature straight to done, with no tracking, delivery or downstream', () => {
    const audit = aPipeline({
      delivery: MERGED_DELIVERY,
      upstream: {
        start: 'audit',
        steps: {
          audit: { prompt: 'Do the step.', onPass: 'audit-review' },
          'audit-review': { gate: true, onPass: 'report', onChanges: 'audit' },
          report: { prompt: 'Do the step.', onPass: 'DONE' },
        },
      },
    })
    const diagram = toMermaid(createFeatureMachine(audit))
    expect(diagram).toContain('feature_report --> feature_done : passed')
    expect(diagram).not.toContain('feature_tracking')
    expect(diagram).not.toContain('feature_delivering')
    expect(diagram).not.toContain('ready_for_review')
  })

  it('draws the tickets node as a command when a command runs it', () => {
    const withCommand = aPipeline({
      upstream: { start: 'tickets', steps: { tickets: { command: 'bernard optimise tickets', onPass: 'DELIVER' } } },
    })
    expect(toMermaid(createFeatureMachine(withCommand))).toContain('state "tickets (command)" as feature_tickets')
    expect(toMermaid(createFeatureMachine(aPipeline({})))).toContain('state "tickets" as feature_tickets')
  })

  it('draws a segment call as the expanded steps of its copy of the segment', () => {
    const pipeline = aPipeline({
      delivery: {
        segments: {
          review: {
            start: 'code-review',
            exits: ['reviewed'],
            steps: { 'code-review': { prompt: 'code-review', onPass: 'reviewed' } },
          },
        },
        graphs: {
          ticket: {
            steps: {
              implement: { prompt: 'implement', onPass: 'review' },
              review: { segment: 'review', exits: { reviewed: 'report' } },
              report: { prompt: 'report', onPass: 'DONE' },
            },
          },
        },
      },
    })
    const diagram = toMermaid(graphState(ticketMachine(pipeline), 'ticket'))
    expect(diagram).toContain('ticket_ticket_implement --> ticket_ticket_review__code_review')
  })

  it('draws the failure routes the project configured', () => {
    const steps = {
      ...DEFAULT_GRAPH.steps,
      'code-review': {
        prompt: 'code-review',
        onPass: 'ready-for-review',
        onFail: { regression: 'implement', default: 'apply-review' },
      },
    }
    const pipeline = aPipeline({ delivery: { graphs: { ticket: { steps } } } })
    const diagram = toMermaid(graphState(ticketMachine(pipeline), 'ticket'))
    expect(diagram).toContain('ticket_ticket_code_review --> ticket_ticket_implement : regression')
    expect(diagram).toContain('ticket_ticket_code_review --> ticket_ticket_BLOCK : regression, no failures left')
    expect(diagram).toContain('ticket_ticket_BLOCK --> ticket_ticket_implement : retry')
    expect(diagram).not.toContain(': block')
  })

  it('keeps the block edges out of the feature diagram', () => {
    const pipeline = aPipeline({})
    expect(toMermaid(createFeatureMachine(pipeline, { runner: fakeRunner({}).runner }))).not.toContain(': block')
  })

  it('draws the lanes of a parallel step as regions of one composite state', () => {
    const pipeline = aPipeline({
      delivery: {
        graphs: {
          ticket: {
            start: 'checks',
            steps: {
              checks: { parallel: ['validate', 'review'], onPass: 'report' },
              report: { prompt: 'report', onPass: 'DONE' },
              validate: { prompt: 'validate' },
              review: { prompt: 'review' },
            },
          },
        },
      },
    })
    const diagram = toMermaid(graphState(ticketMachine(pipeline), 'ticket'))
    expect(diagram).toContain('state "checks" as ticket_ticket_checks {')
    expect(diagram.split('\n').filter((line) => line.trim() === '--')).toHaveLength(1)
    expect(diagram).toContain('state "validate" as ticket_ticket_checks_validate_validate')
    expect(diagram).toContain('state "review" as ticket_ticket_checks_review_review')
    expect(diagram).toContain('ticket_ticket_checks --> ticket_ticket_report : passed')
  })
})

describe('the diagram of the tracking state', () => {
  it('draws tracking between tickets and delivering', () => {
    const diagram = toMermaid(createFeatureMachine(aPipeline({})))
    expect(diagram).toContain('state "tracking" as feature_tracking')
    expect(diagram).toContain('feature_tickets --> feature_tracking : passed')
    expect(diagram).toContain('feature_tracking --> feature_delivering : done')
  })
})
