# Graphs and pipelines

Each recipe changes the steps a ticket or a feature goes through, in `.factory/pipelines.ts`. An agent step is a call, `agent(prompt, options)`: `agent` comes from `@theodo/bernard/config`, the core's prompts from `@theodo/bernard/prompts`.

**I want to…**

- change a step: [add one](#add-a-step-to-the-delivery-graph), [remove one](#remove-a-step-or-a-gate), [change its model](#run-a-step-on-another-model), [limit what it writes](#restrict-what-a-step-may-write)
- choose what follows: [a failure](#route-a-failure-by-its-class), [the last step](#end-a-graph)
- ask a human: [accept an ADR before the tickets](#have-a-human-accept-an-adr-before-the-tickets), [send changes back to an agent step](#send-a-gates-changes-back-to-an-agent-step)
- have several: [graphs](#deliver-tickets-through-different-graphs), [a review for docs tickets](review-and-prompts.md#review-docs-and-demo-tickets-apart), [a review that looks at the page](review-and-prompts.md#review-the-pages-a-viewer-ticket-changes), [pipelines](#run-different-kinds-of-work-through-named-pipelines), [one with no feature to name](#run-a-pipeline-with-no-feature-to-name), [steps they share](segments.md#share-a-chain-of-steps-between-graphs)
- [change how the core merges](segments.md#override-a-core-segment)

**Check it worked**, after any of them: `bernard pipeline` draws the result.

## Add a step to the delivery graph

Say every ticket goes through a security audit after the code review.

1. Write its prompt with `definePrompt`, in `.factory/prompts/security-audit.ts` ([Write a prompt](../overlay/prompts.md#write-a-prompt)).
2. Insert a step that runs it in the graph. `delivery.graphs` replaces the core's, so write it whole:

```ts
feature: {
  delivery: {
    graphs: {
      ticket: {
        steps: {
          implement: agent(implement(), { onPass: 'validate' }),
          validate: agent(validate(), { onPass: 'code-review', onFail: 'implement' }),
          'code-review': agent(codeReview(), {
            onPass: 'security-audit',
            onFail: 'apply-review',
            onExhausted: 'security-audit',
            subagents: coreReviewers,
          }),
          'apply-review': agent(applyReview(), { onPass: 'code-review' }),
          'security-audit': agent(securityAudit(), { onPass: 'merge', onFail: 'implement' }),
          merge: { segment: 'merge', exits: { merged: 'DONE' } },
        },
      },
    },
  },
},
```

The new step may write anywhere: to restrict it, give it a scope ([below](#restrict-what-a-step-may-write)).

## Remove a step or a gate

Reconnect the edges around it. Say the team reviews no ticket's pull request before it lands: take the gate out and end the graph on `merge`.

```ts
validate: agent(validate(), { onPass: 'merge', onFail: 'implement' }),
merge: { segment: 'merge', exits: { merged: 'DONE' } },
```

The tickets then land on the feature branch (the base branch under `per-ticket`), and the team reviews the feature's pull request only.

To keep a gate but let it decide alone, set its `policy: 'decide-and-log'` instead. `DONE` cannot follow a gate: the gate sits before the ending ([ADR-0056](../adr/0056-how-a-ticket-ends.md)).

## Route a failure by its class

A step's failure class can go to a different step. In the core's `merge` segment, `conflict` and `uncommitted` go back to `prepare` and `ci-red` goes to `ci-fix`, as the command's result says:

```ts
land: {
  command: 'bernard merge',
  onPass: 'merged',
  onFail: { conflict: 'prepare', uncommitted: 'prepare', 'ci-red': 'ci-fix' },
},
```

A class the map does not name retries the step, or takes the `default` route when the map has one. The step's session is told the classes the map names. A command reports its class in its `result.json`.

## Run a step on another model

A step names a tier, `fast`, `balanced` or `deep`, and its session runs on the model the harness maps to it. Say the validation is cheap work and the implementation is not:

```ts
validate: agent(validate(), { onPass: 'ready-for-review', onFail: 'implement', model: 'fast' }),
implement: agent(implement(), { onPass: 'validate', model: 'deep' }),
```

- A step without `model` runs on the session's default model.
- `bernard run -m <model>` overrides every tier.
- The end line of the step and the viewer show the model it ran on.
- On Pi and GitHub Copilot, a tier that `models` leaves out fails the load of the config ([Switch harness](../overlay.md#switch-harness)).
- An upstream step written with `interactive` takes no `model`: it runs in your own harness.

## Restrict what a step may write

In `.factory/pipelines.ts`:

```ts
feature: {
  scopes: {
    implement: { write: ['src/**', 'test/**'] },
    validate: { write: ['tmp/**'] },
  },
},
```

A scope is keyed by the step's id (`<call>--<step>` for a step of a segment call), so two steps that run one prompt each have their own. A step without a scope may write anywhere. A step that changes a file outside its scope fails, and the file is restored.

A scope only adds paths: `!docs/adr/**` excludes nothing. To keep a step out of a folder, list its siblings one by one, as this repo does for `implement`, `apply-review`, `write` and `config`, which may write all of `docs/` but `docs/adr/`.

## Deliver tickets through different graphs

Say a feature splits into backend and frontend tickets, which do not go through the same steps. Declare a graph for each:

```ts
feature: {
  delivery: {
    graphs: {
      backend: {
        description: 'The API and the database.',
        steps: {
          implement: agent(implement(), { onPass: 'validate' }),
          validate: agent(validate(), { onPass: 'merge', onFail: 'implement' }),
          merge: { segment: 'merge', exits: { merged: 'DONE' } },
        },
      },
      frontend: {
        description: 'The screens, the components and their tests.',
        start: 'design',
        steps: {
          design: agent(design(), { onPass: 'implement' }),
          implement: agent(implement(), { onPass: 'merge' }),
          merge: { segment: 'merge', exits: { merged: 'DONE' } },
        },
      },
    },
  },
},
```

- **The `description`** sends a ticket to its graph: the core's `tickets` prompt reads it to write each ticket's `graph` ([ADR-0028](../adr/0028-several-ticket-flows-in-one-pipeline.md), [IDR](../idr/pipeline-graph.md#the-tickets-and-their-graphs)).
- With several graphs, one without a description is refused, and a ticket that names none fails the `tickets` step.

## Run different kinds of work through named pipelines

Say the repo ships features and bugfixes, which share neither their upstream steps nor their ticket graphs. Declare a pipeline for each ([ADR-0045](../adr/0045-named-pipelines.md)):

```ts
import { agent, definePipelines } from '@theodo/bernard/config'
import { tickets } from '@theodo/bernard/prompts'
import { plan, spec, triage } from './prompts.js'

export default definePipelines({
  pipelines: {
    feature: {
      upstream: {
        start: 'spec',
        steps: {
          spec: agent(spec(), { onPass: 'spec-review' }),
          'spec-review': { gate: true, onPass: 'plan', onChanges: 'spec' },
          plan: agent(plan(), { onPass: 'tickets' }),
          tickets: agent(tickets(), { onPass: 'DELIVER' }),
        },
      },
      delivery: { graphs: { ticket: { /* … */ } } },
    },
    bugfix: {
      upstream: {
        start: 'triage',
        steps: {
          triage: agent(triage(), { onPass: 'tickets' }),
          tickets: agent(tickets(), { onPass: 'DELIVER' }),
        },
      },
      delivery: { graphs: { fix: { /* calls the review segment */ } } },
    },
  },
  segments: { review: { /* as above */ } },
})
```

The segments they share are declared once, beside them. The default pipeline is chosen in `.factory/factory.config.ts`:

```ts
defaultPipeline: 'feature',
```

- `bernard run <slug> -p bugfix` runs the second; without `--pipeline`, `feature` runs.
- Without a `defaultPipeline`, `bernard run` picks the pipeline at a terminal, and elsewhere lists the declared pipelines when the flag is missing.
- The record keeps the pipeline's name, and a resumed feature goes on in it.
- An upstream graph ends at `DELIVER`, from its `tickets` step, or at `DONE`, which [ends the feature without tickets](../overlay/pipeline.md#end-the-feature-without-tickets). A review is a gate step ([IDR](../idr/pipeline-graph.md#checks-at-load)).

## Run a pipeline with no feature to name

A pipeline that runs on a schedule, such as the core's `optimise` and `maintenance`, has no feature to name. Set `feature: 'generated'` on it in `.factory/pipelines.ts`:

```ts
nightly: { feature: 'generated', upstream: { /* … */ } },
```

- `bernard run --pipeline nightly` names the feature `nightly-<YYYY-MM-DD>`, on the UTC date, prints it, and asks nothing, at a terminal or not.
- A second run the same day gets `nightly-<date>-2`, then `-3`: a name is taken when it has a record, records of its tickets, or a run that holds it. The records of the first are left as they are.
- A feature you give is used as is, a tracker key included.
- `--fresh` needs the feature to restart: without one, it is a usage error.
- In the viewer, *Nouveau run* disables *Feature* and *Repartir de zéro* on such a pipeline, and the server names the feature as `bernard run` does.
- With `required`, the default, `bernard run` asks for the feature at a terminal, and is a usage error without one.

## Have a human accept an ADR before the tickets

In this repo, only `plan` writes an ADR, as `Proposed`. An `adr` [segment](segments.md) of `.factory/pipelines.ts` has a human accept it before any ticket is built on it. Any pipeline can call it after the step that writes its ADRs:

```ts
import { agent, definePipelines, SYNC_SEGMENT } from '@theodo/bernard/config'

export default definePipelines({
  pipelines: {
    feature: {
      upstream: {
        start: 'plan',
        steps: {
          plan: agent(plan(), { onPass: 'adr' }),
          adr: { segment: 'adr', exits: { accepted: 'tickets', 'changes-requested': 'plan' } },
          tickets: agent(tickets(), { onPass: 'DELIVER' }),
        },
      },
    },
  },
  segments: {
    adr: {
      start: 'proposed',
      exits: ['accepted', 'changes-requested'],
      steps: {
        proposed: {
          script: 'proposed-adrs.sh',
          onPass: 'accepted',
          onFail: { 'adr-proposed': 'review' },
          maxFailures: 10,
        },
        review: { gate: true, onPass: 'pull', onChanges: 'changes-requested' },
        pull: { ...SYNC_SEGMENT.steps.pull, onPass: 'accept' },
        prepare: SYNC_SEGMENT.steps.prepare,
        accept: { script: 'accept-adrs.sh', onPass: 'accepted' },
      },
    },
  },
})
```

- **`proposed`** runs a script of `.factory/scripts/`, which commits and pushes what `plan` changed under `docs/adr/`, a removal included. It fails with the class `adr-proposed` when an ADR holds a `Proposed · ` line, and its handoff then holds the text of each `Proposed` ADR under its path, which the viewer shows in the *Handoff* tab of the step's attempt. Otherwise it passes, and the segment is left at once.
- **`review`**, `adr--review` in the run, waits for the human. Approve it, request changes with feedback, or rework the ADR and the plan by hand on the feature branch, push, then approve.
- **`pull`** and **`prepare`** are the steps of the core's `sync` segment, which take in what the human pushed. They are spread because no segment calls a segment.
- **`accept`** switches each `Proposed · ` line to `Accepted · `, commits and pushes: the tickets start from the accepted ADR.
- **`maxFailures: 10`**: each trip to the gate counts as a failure of `proposed`. With the default budget of 2, the third would block the feature instead of asking.

`pnpm demo:adr-review` draws the segment and runs its integration test on fakes.

## Send a gate's changes back to an agent step

A gate's `onChanges` names the step a change request goes to. That step runs again with the reviewer's words in its request's `feedback`, and the graph leads back to the gate. Say a human reviews every plan:

```ts
'plan-review': { gate: true, onPass: 'tickets', onChanges: 'plan' },
```

The `plan` prompt then applies its `feedback`, as this repo's does for `adr--review`. A gate with no `onChanges` leaves the changes to the team.

## End a graph

`DONE` follows one of three endings, and every ticket graph and every `downstream` has exactly one ([ADR-0056](../adr/0056-how-a-ticket-ends.md)). A ticket graph ends on what the ticket shares, `merge` or `report`; only a feature may end on `ready-for-review` ([ADR-0080](../adr/0080-what-a-ticket-shares-when-it-ends.md)):

```ts
// The factory lands the ticket on its merge target: its dependents get its code
merge: { segment: 'merge', exits: { merged: 'DONE' } },
// A graph that lands no code, such as a spike: an agent step named `report` says what it found, which its dependents read
report: agent(report(), { onPass: 'DONE' }),
// The downstream only: the team merges the feature's pull request
'ready-for-review': { segment: 'ready-for-review', exits: { ready: 'DONE' } },
```

- `merge` and `ready-for-review` are core segments: [override one](segments.md#override-a-core-segment) by declaring a segment of the same name.
- The config load refuses a graph where `DONE` follows anything else, a gate included, and a ticket graph that ends on `ready-for-review`.

To merge after a human approved, write the gate between the two. To leave the pull request to the team and go on without its code, pass from `ready-for-review` to `report` instead:

```ts
'ready-for-review': { segment: 'ready-for-review', exits: { ready: 'human-review' } },
'human-review': { gate: true, onPass: 'merge', onChanges: 'apply-review' },
merge: { segment: 'merge', exits: { merged: 'DONE' } },
```

- Approving the gate lands the code. When the team merged the pull request on the forge instead, `merge` finds the branch landed and passes.
- Where a push rule keeps Bernard off the merge target, the team merges on the forge: `merge` blocks on the refused push, and a `retry` passes once the merge is done.

To end the feature differently, write the pipeline's [`downstream`](../overlay/pipeline.md#the-downstream), which shows one that lands the feature. It runs once every ticket is done, and ends on one of the same three.

## Give a ticket the report of a spike

Say a spike measures whether an index is needed, and a later ticket adds it only when the spike says so. End the spike's graph on `report`, and make the ticket depend on the spike:

- The ticket starts from its merge target once the spike is `DONE`, with none of the spike's commits ([ADR-0080](../adr/0080-what-a-ticket-shares-when-it-ends.md)). A ticket whose code others need ends on `merge`.
- Each of its steps gets the request's `reports`, one `{ ticket, step, handoffDir }` per dependency that ends on `report`: `handoffDir` holds the `handoff.json` of that report's last passed attempt. A report missing from the records blocks the step.
- `pnpm demo:dependency-reports` shows it in the demo app, where ticket 05 reads the report of the spike 04.
