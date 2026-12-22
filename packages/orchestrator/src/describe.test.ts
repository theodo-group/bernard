import { lanesOf } from '@bernard/contracts/graph'
import { deliveryGraphs, PipelineSchema } from '@bernard/contracts/pipeline'
import { aPipeline, REVIEWED_UPSTREAM } from '@bernard/testing/feature'
import { describe, expect, it } from 'vitest'
import { describePipelines, stepTable } from '#orchestrator/describe.ts'

describe('the page that describes pipelines', () => {
  it('names, in the page of a pipeline, the segment each step of its graphs belongs to', () => {
    const pipeline = aPipeline({
      delivery: {
        segments: {
          review: { start: 'code-review', exits: ['reviewed'], steps: { 'code-review': { onPass: 'reviewed' } } },
        },
        graphs: {
          api: {
            steps: {
              implement: { onPass: 'review' },
              review: { segment: 'review', exits: { reviewed: 'report' } },
              report: { onPass: 'DONE' },
            },
          },
        },
      },
    })
    const page = describePipelines({ main: pipeline })
    expect(page).toContain('| `review--code-review` (segment `review`), runs `code-review` | 2 failures | `report`')
    expect(page).toContain('| `implement` |')
  })

  it('describes the downstream: its heading, the base it targets, its start step and its steps', () => {
    const downstream = { start: 'wrap-up', steps: { 'wrap-up': { skill: 'report', onPass: 'DONE' } } }
    const page = describePipelines({ main: aPipeline({ baseBranch: 'develop', downstream }) })
    expect(page).toContain('### Downstream')
    expect(page).toContain("on the feature's branch, and targets `develop`. It starts at `wrap-up`")
    expect(page).toContain('| `wrap-up`, runs `report` | 2 failures | `DONE` | `wrap-up` | `BLOCK` |')
  })

  it('describes an upstream that ends the feature: its ending, and no DELIVER, delivery or downstream', () => {
    const upstream = {
      start: 'audit',
      steps: {
        audit: { onPass: 'audit-review' },
        'audit-review': { gate: true, onPass: 'wrap-up', onChanges: 'audit' },
        'wrap-up': { skill: 'report', onPass: 'DONE' },
      },
    }
    const page = describePipelines({ audit: aPipeline({ upstream }) })
    expect(page).toContain(
      'A feature goes through `audit` → `audit-review` (gate) → `wrap-up` (runs `report`), then ends on `report`: with no `tickets` step, it delivers no ticket and runs no downstream.',
    )
    expect(page).toContain('It starts at `audit`; `DONE` ends the feature on its ending, `report`.')
    expect(page).not.toContain('DELIVER')
    expect(page).not.toContain('### Downstream')
    expect(page).toContain('feature_wrap_up --> feature_done : passed')
  })

  it('names the ending of an upstream that ends the feature on a call to ready-for-review', () => {
    const upstream = {
      start: 'audit',
      steps: { audit: { onPass: 'end' }, end: { segment: 'ready-for-review', exits: { ready: 'DONE' } } },
    }
    const page = describePipelines({ audit: aPipeline({ upstream }) })
    expect(page).toContain('`DONE` ends the feature on its ending, `ready-for-review`.')
  })

  it('says the lanes a parallel step runs at once, and no pass target for a lane', () => {
    const { delivery } = PipelineSchema.parse({
      delivery: {
        graphs: {
          ticket: {
            start: 'implement',
            steps: {
              implement: { onPass: 'checks' },
              checks: { parallel: ['validate', 'review'], onPass: 'report', onFail: 'implement' },
              report: { onPass: 'DONE' },
              validate: {},
              review: {},
            },
          },
        },
      },
    })
    const { ticket } = deliveryGraphs(delivery)
    if (ticket === undefined) {
      throw new Error('no ticket graph')
    }
    const table = stepTable(ticket)
    expect(table).toContain('| `checks`, runs `validate`, `review` at once | 2 failures | `report` |')
    expect(table).toContain('| `validate` | 2 failures |  |')
    expect(lanesOf(ticket)).toEqual({ checks: ['validate', 'review'] })
  })

  it.each([
    ['per-ticket', 'pull requests: per-ticket (to develop)'],
    ['per-feature', 'pull requests: per-feature (to the feature branch, `feat/<feature>-<slug>`)'],
  ] as const)('says where the pull requests go under %s', (pullRequests, line) => {
    const pipeline = aPipeline({ baseBranch: 'develop', delivery: { pullRequests } })
    expect(describePipelines({ main: pipeline })).toContain(line)
  })

  it.each([
    ['command', { command: 'bernard optimise tickets' }],
    ['script', { script: 'split.sh' }],
  ])('says that the tickets of a pipeline whose upstream declares a tickets %s come from a command', (_, step) => {
    const upstream = { start: 'spec', steps: { spec: { onPass: 'tickets' }, tickets: { ...step, onPass: 'DELIVER' } } }
    const page = describePipelines({ main: aPipeline({ upstream }) })
    expect(page).toContain('A feature goes through `spec` → `tickets` (command), then each ticket')
  })

  it('names the skill of a tickets step that runs a custom skill', () => {
    const upstream = {
      start: 'spec',
      steps: { spec: { onPass: 'tickets' }, tickets: { skill: 'bugfix-tickets', onPass: 'DELIVER' } },
    }
    const page = describePipelines({ main: aPipeline({ upstream }) })
    expect(page).toContain('A feature goes through `spec` → `tickets` (runs `bugfix-tickets`), then each ticket')
  })

  it('does not name the skill of a tickets step that runs tickets', () => {
    const upstream = { start: 'tickets', steps: { tickets: { skill: 'tickets', onPass: 'DELIVER' } } }
    const page = describePipelines({ main: aPipeline({ upstream }) })
    expect(page).toContain('A feature goes through `tickets`, then each ticket')
  })

  it('walks the upstream from its start, with the kind of each step that is not a plain run', () => {
    expect(describePipelines({ main: aPipeline({ upstream: REVIEWED_UPSTREAM }) })).toContain(
      'A feature goes through `research` → `spec` → `spec-review` (gate) → `plan` (interactive) → `tickets`, then each ticket',
    )
  })

  it('walks the pass edges only, and tabulates a step off that path with its route', () => {
    const upstream = {
      start: 'spec',
      steps: {
        spec: { onPass: 'spec-review' },
        'spec-review': { gate: true, onPass: 'tickets', onChanges: 'rework' },
        rework: { onPass: 'spec-review' },
        tickets: { onPass: 'DELIVER' },
      },
    }
    const page = describePipelines({ main: aPipeline({ upstream }) })
    expect(page).toContain('A feature goes through `spec` → `spec-review` (gate) → `tickets`, then each ticket')
    expect(page).toContain('| `spec-review` | gate, block | `tickets` | changes: `rework` | |')
    expect(page).toContain('| `rework` | 2 failures | `spec-review` |')
  })

  it('marks a parallel step of the upstream in the walk of the pass edges', () => {
    const upstream = {
      start: 'spec',
      steps: {
        spec: { onPass: 'checks' },
        checks: { parallel: ['lint', 'audit'], onPass: 'tickets' },
        lint: { command: 'pnpm lint' },
        audit: { command: 'pnpm audit' },
        tickets: { onPass: 'DELIVER' },
      },
    }
    expect(describePipelines({ main: aPipeline({ upstream }) })).toContain(
      'A feature goes through `spec` → `checks` (parallel) → `tickets`, then each ticket',
    )
  })

  it('tabulates an interactive step with its pass target and no budget', () => {
    expect(describePipelines({ main: aPipeline({ upstream: REVIEWED_UPSTREAM }) })).toContain(
      '| `plan` | interactive | `tickets` | | |',
    )
  })
})

describe('the pull requests of a pipeline, in its page', () => {
  it('names the feature branch with the default template', () => {
    expect(describePipelines({ main: aPipeline({}) })).toContain('the feature branch, `feat/<feature>-<slug>`')
  })

  it('names the feature branch with the template the project sets', () => {
    const page = describePipelines(
      { main: aPipeline({}) },
      { branches: { feature: 'feature/{feature}_{slug}', ticket: 'feature/{feature}.{ticket}' } },
    )

    expect(page).toContain('the feature branch, `feature/<feature>_<slug>`')
  })
})

describe('the page of the feature machine', () => {
  it('draws the tracking state of the feature', () => {
    const page = describePipelines({ main: aPipeline({}) })
    expect(page).toContain('state "tracking" as feature_tracking')
  })
})
