import { agent, definePipelines, interactive, MERGE_SEGMENT, READY_FOR_REVIEW_SEGMENT, z } from '@theodo/bernard/config'
import { applyReview, codeReview, coreReviewers, implement, report, tickets, validate } from '@theodo/bernard/prompts'
import { audit } from './prompts/audit.ts'
import { bugfixTickets } from './prompts/bugfix-tickets.ts'
import { measure } from './prompts/measure.ts'
import { plan } from './prompts/plan.ts'

const CHECKS_HANDOFF = {
  baseBranch: z.string().min(1).describe('The branch the change merged with to run the checks.'),
  hadConflicts: z.boolean().describe('Whether the merge with the base had conflicts to resolve.'),
  fixRounds: z.int().min(0).describe('How many rounds of fixes it took to get `pnpm check` green.'),
}

const planStep = interactive(plan(), {
  description: 'Plan a feature with the developer, in its `plan.md`.',
  onPass: 'tickets',
})

// A graph that lands no code: it ends on the `report` step, so what it measured stays in its report (IDR steps-and-endings).
const spike = {
  description:
    'A question to answer by measuring, not a change to land: it depends on a `storage` ticket when it measures its code, and it ends on a report.',
  start: 'measure',
  steps: {
    measure: agent(measure, { onPass: 'report' }),
    report: agent(report(), { onPass: 'DONE' }),
  },
} as const

// Warning: a step runs a `command` or a `script`, never both, so the core's command is left out of what the scripts spread.
const { command: _merge, ...land } = MERGE_SEGMENT.steps.land
const { command: _readyForReview, ...publish } = READY_FOR_REVIEW_SEGMENT.steps.publish

export default definePipelines({
  pipelines: {
    feature: {
      // The dev already validated the plan: the run starts from it.
      upstream: {
        start: 'plan',
        steps: {
          plan: planStep,
          tickets: agent(tickets(), { onPass: 'DELIVER' }),
        },
      },
      // No one answers during the demo: the orchestrator logs the open questions and goes on.
      openQuestions: 'decide-and-log',
      scopes: {
        implement: { write: ['src/**', 'test/**', 'db/migrations/**'] },
        'apply-review': { write: ['src/**', 'test/**', 'db/migrations/**'] },
        // The lanes of `checks` may not share a scope: `code-review` has none, so it may write only into `validate`'s.
        validate: { write: ['tmp/**'] },
        measure: { write: ['tmp/**'] },
      },
      delivery: {
        graphs: {
          api: {
            description:
              'An endpoint or a handler: it depends on a `storage` ticket when it reads the data, and a human reviews it.',
            steps: {
              implement: agent(implement(), { onPass: 'lint' }),
              // A command step: no session, no model. A red lint goes back to `implement`, twice at most.
              lint: { command: 'pnpm lint', onPass: 'checks', onFail: 'implement', maxFailures: 2, timeout: '2m' },
              // A parallel step: `validate` and `code-review` are its lanes, which run at once in the ticket's working
              // copy. When one fails the other ends first, then the first failed lane picks the route. Out of rounds,
              // the ticket still goes on to the gate.
              checks: {
                parallel: ['validate', 'code-review'],
                onPass: 'human-review',
                onFail: { validate: 'implement', 'code-review': 'apply-review' },
                onExhausted: 'human-review',
              },
              validate: agent(validate(), { model: 'fast' }),
              'code-review': agent(codeReview(), { model: 'deep', subagents: coreReviewers }),
              'apply-review': agent(applyReview(), { onPass: 'checks' }),
              // No reviewer in the demo: the gate approves and logs it, before the ticket's pull request is made ready.
              'human-review': {
                gate: true,
                onPass: 'ready-for-review',
                onChanges: 'implement',
                policy: 'decide-and-log',
              },
              // The `api` ticket ends on `ready-for-review` (IDR steps-and-endings): the team merges its pull request, so its dependents stack on its branch.
              'ready-for-review': { segment: 'ready-for-review', exits: { ready: 'DONE' } },
            },
          },
          // A `storage` ticket ends on `merge` (IDR steps-and-endings): it lands, with no pull request of its own, on the
          // feature's branch (per-feature) or the base branch (per-ticket), and its dependents start from there (ADR-0041, ADR-0051).
          storage: {
            description: 'The data layer: it depends on no `api` ticket, and it ends on `merge`.',
            steps: {
              implement: agent(implement(), { onPass: 'validate' }),
              validate: agent(validate(), { onPass: 'merge', onFail: 'implement', model: 'fast' }),
              merge: { segment: 'merge', exits: { merged: 'DONE' } },
            },
          },
          spike,
        },
      },
      // The feature's pull request is opened by its downstream, once every ticket is done, always against the base branch.
      downstream: {
        start: 'ready-for-review',
        steps: { 'ready-for-review': { segment: 'ready-for-review', exits: { ready: 'DONE' } } },
      },
    },
    // A bugfix reuses the review loop of factory.config.ts, and its tickets open their pull requests to develop (ADR-0051).
    bugfix: {
      // A bugfix goes into develop: its feature branch starts there.
      baseBranch: 'develop',
      // The declared `tickets` step runs the overlay's `bugfix-tickets` prompt: `feature` keeps the core's `tickets` prompt.
      upstream: {
        start: 'plan',
        steps: {
          plan: planStep,
          tickets: agent(bugfixTickets({ maxTickets: 4 }), { onPass: 'DELIVER' }),
        },
      },
      openQuestions: 'decide-and-log',
      scopes: {
        implement: { write: ['src/**', 'test/**'] },
        'review--apply-review': { write: ['src/**', 'test/**'] },
        validate: { write: ['tmp/**'] },
        measure: { write: ['tmp/**'] },
        'review--code-review': { write: ['tmp/**'] },
      },
      delivery: {
        // Tickets branch from develop and their pull requests target it: the feature branch holds only the plan and the tickets.
        pullRequests: 'per-ticket',
        graphs: {
          api: {
            description:
              'An endpoint or a handler: it depends on a `storage` ticket when it reads the data, and a human reviews it.',
            start: 'shared-risk',
            steps: {
              // A script of `.factory/scripts/` reads the tickets handoff from the request's `ticketsHandoffDir`.
              'shared-risk': { script: 'shared-risk.mjs', onPass: 'implement' },
              implement: agent(implement(), { onPass: 'validate' }),
              validate: agent(validate(), { onPass: 'lint', onFail: 'implement', model: 'fast' }),
              // A command step: no session, no model. A red lint goes back to `implement`, twice at most.
              lint: { command: 'pnpm lint', onPass: 'review', onFail: 'implement', maxFailures: 2, timeout: '2m' },
              review: { segment: 'review', exits: { reviewed: 'human-review' } },
              // The gate approves and logs it, before the ticket's pull request to develop is made ready.
              'human-review': {
                gate: true,
                onPass: 'ready-for-review',
                onChanges: 'implement',
                policy: 'decide-and-log',
              },
              'ready-for-review': { segment: 'ready-for-review', exits: { ready: 'DONE' } },
            },
          },
          // A `storage` ticket ends on `merge`: it lands on develop.
          storage: {
            description: 'The data layer: it depends on no `api` ticket, and it ends on `merge`.',
            start: 'shared-risk',
            steps: {
              'shared-risk': { script: 'shared-risk.mjs', onPass: 'implement' },
              implement: agent(implement(), { onPass: 'validate' }),
              validate: agent(validate(), { onPass: 'merge', onFail: 'implement', model: 'fast' }),
              merge: { segment: 'merge', exits: { merged: 'DONE' } },
            },
          },
          spike,
        },
      },
    },
    // An analysis that delivers no ticket: its upstream ends the feature on the core's `report` prompt, with no `tickets` step
    // and no downstream. The gate approves and logs the audit before the report.
    audit: {
      upstream: {
        start: 'audit',
        steps: {
          audit: agent(audit, { onPass: 'audit-review' }),
          'audit-review': { gate: true, onPass: 'report', onChanges: 'audit', policy: 'decide-and-log' },
          report: agent(report(), { onPass: 'DONE' }),
        },
      },
      openQuestions: 'decide-and-log',
    },
  },
  segments: {
    // The demo has no forge: the core's `merge` and `ready-for-review` segments are spread as they are, down to their command
    // step, whose command gives way to a script of `.factory/scripts/`, which merges the target, plays the CI with `pnpm check` and pushes, with the
    // exit codes and the `result.json` of `bernard merge` and `bernard ready-for-review` (IDR steps-and-endings).
    merge: { ...MERGE_SEGMENT, steps: { ...MERGE_SEGMENT.steps, land: { ...land, script: 'land.sh' } } },
    'ready-for-review': {
      ...READY_FOR_REVIEW_SEGMENT,
      steps: { ...READY_FOR_REVIEW_SEGMENT.steps, publish: { ...publish, script: 'publish.sh' } },
    },
    // The review loop, written once for any graph to call (ADR-0043). Out of rounds, the ticket still goes on.
    review: {
      start: 'code-review',
      exits: ['reviewed'],
      steps: {
        'code-review': agent(codeReview(), {
          onPass: 'reviewed',
          onFail: 'apply-review',
          onExhausted: 'reviewed',
          model: 'deep',
          subagents: coreReviewers,
        }),
        'apply-review': agent(applyReview(), { onPass: 'code-review' }),
      },
    },
  },
  // Fields the next steps read, added to the core's handoffs: the sessions fill them from their descriptions alone.
  handoffs: {
    // Every step of a ticket reads it from the `handoff.json` in its request's `ticketsHandoffDir`.
    tickets: {
      sharedRisk: z
        .string()
        .min(1)
        .describe('The one risk every ticket of the feature must keep in mind, such as a behaviour a fix could break.'),
    },
    validate: {
      routes: z
        .array(
          z.strictObject({
            method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
            path: z.string().min(1).describe('As `src/server.ts` registers it, such as `/employees/:id/reports`.'),
            tested: z.boolean().describe('Whether a test in `test/` calls the route.'),
          }),
        )
        .describe('Every HTTP route the change adds or changes.'),
    },
    measure: {
      figures: z
        .array(z.strictObject({ what: z.string().min(1), value: z.string().min(1) }))
        .describe(
          'Each figure measured, with its unit, such as `{ what: "monthly totals, 100,000 expenses", value: "42 ms" }`.',
        ),
      sourceUrl: z
        .url({ protocol: /^https?$/ })
        .describe('The page of the documentation or the issue the measure answers, as an `http(s)` URL.'),
    },
    // The core's `prepare` and `describe` skills answer with these on top of their own: the sessions fill them from their descriptions alone.
    prepare: CHECKS_HANDOFF,
    describe: CHECKS_HANDOFF,
  },
})
