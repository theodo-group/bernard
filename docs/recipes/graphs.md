# Graphs and pipelines

Each recipe changes the steps a ticket or a feature goes through, in `.factory/pipelines.ts`.

**I want to…**

- change a step: [add one](#add-a-step-to-the-delivery-graph), [remove one](#remove-a-step-or-a-gate), [change its model](#run-a-step-on-another-model), [limit what it writes](#restrict-what-a-step-may-write)
- choose what follows: [a failure](#route-a-failure-by-its-class), [the last step](#end-a-graph)
- have several: [graphs](#deliver-tickets-through-different-graphs), [a review for docs tickets](#review-docs-and-demo-tickets-apart), [pipelines](#run-different-kinds-of-work-through-named-pipelines), [steps they share](#share-a-chain-of-steps-between-graphs)
- [change how the core merges](#override-a-core-segment)

**Check it worked**, after any of them: `bernard pipeline` draws the result.

## Add a step to the delivery graph

Say every ticket goes through a security audit after the code review.

1. Write the skill in `.factory/skills/security-audit/SKILL.md`, with `disable-model-invocation: true`.
2. Insert it in the graph. `delivery.graphs` replaces the core's, so write it whole:

```ts
feature: {
  delivery: {
    graphs: {
      ticket: {
        steps: {
          implement: { onPass: 'validate' },
          validate: { onPass: 'code-review', onFail: 'implement' },
          'code-review': { onPass: 'security-audit', onFail: 'apply-review', onExhausted: 'security-audit' },
          'apply-review': { onPass: 'code-review' },
          'security-audit': { onPass: 'ready-for-review', onFail: 'implement' },
          'ready-for-review': { segment: 'ready-for-review', exits: { ready: 'DONE' } },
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
validate: { onPass: 'merge', onFail: 'implement' },
merge: { segment: 'merge', exits: { merged: 'DONE' } },
```

The tickets then land on the feature branch (the base branch under `per-ticket`), and the team reviews the feature's pull request only.

To keep a gate but let it decide alone, set its `policy: 'decide-and-log'` instead. `DONE` cannot follow a gate: the gate sits before the ending ([ADR-0041](../adr/0041-who-opens-the-features-pull-request.md), [ADR-0056](../adr/0056-how-a-ticket-ends.md)).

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
validate: { onPass: 'ready-for-review', onFail: 'implement', model: 'fast' },
implement: { onPass: 'validate', model: 'deep' },
```

- A step without `model` runs on the session's default model.
- `bernard run -m <model>` overrides every tier.
- The end line of the step and the viewer show the model it ran on.
- On Pi and GitHub Copilot, a tier that `models` leaves out fails the load of the config ([Switch harness](../overlay.md#switch-harness)).
- An `interactive` upstream step (`interactive: true`) takes no `model`: it runs in your own harness.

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

A scope is keyed by the step's id (`<call>--<step>` for a step of a segment call), so two steps that run one skill each have their own. A step without a scope may write anywhere. A step that changes a file outside its scope fails, and the file is restored.

## Deliver tickets through different graphs

Say a feature splits into backend and frontend tickets, which do not go through the same steps. Declare a graph for each:

```ts
feature: {
  delivery: {
    graphs: {
      backend: {
        description: 'The API and the database.',
        steps: {
          implement: { onPass: 'validate' },
          validate: { onPass: 'merge', onFail: 'implement' },
          merge: { segment: 'merge', exits: { merged: 'DONE' } },
        },
      },
      frontend: {
        description: 'The screens, the components and their tests.',
        start: 'design',
        steps: {
          design: { onPass: 'implement' },
          implement: { onPass: 'merge' },
          merge: { segment: 'merge', exits: { merged: 'DONE' } },
        },
      },
    },
  },
},
```

- **The `description`** sends a ticket to its graph: the core's `tickets` skill reads it to write each ticket's `graph` ([ADR-0028](../adr/0028-several-ticket-flows-in-one-pipeline.md), [ADR-0065](../adr/0065-how-the-tickets-step-learns-the-graphs.md)).
- With several graphs, one without a description is refused, and a ticket that names none fails the `tickets` step.

## Review docs and demo tickets apart

This repo's `docs-demo` graph reviews a ticket that changes only docs and the demo with a script and a read-only skill at once, both answered by one writer:

```ts
review: { parallel: ['verify', 'proofread'], onPass: 'merge', onFail: 'write' },
verify: { script: 'verify' },
proofread: { model: 'deep' },
```

- `write` gets the failure of each failed lane, and with no `onExhausted` a ticket blocks once `review` spent its failures. `proofread` has no write scope, so it is read-only.
- **Why not the `ticket` graph**: across 27 docs and demo tickets, `code-review` took 61% of the cost for one major or blocking finding in Markdown, and some demos passed without being run. `verify` runs each declared demo, or says why it did not. The price: 18 of the 28 major or blocking findings were in the demo, and no code reviewer reads the demo scripts anymore. `proofread` only looks for a demo that could pass while its claim is false.

## Share a chain of steps between graphs

Say two graphs review their tickets the same way. Write the chain once in the `segments` of `.factory/pipelines.ts`, beside `pipelines`, which every pipeline can call ([ADR-0043](../adr/0043-how-ticket-graphs-share-segments.md)):

```ts
segments: {
  review: {
    start: 'code-review',
    exits: ['reviewed'],
    steps: {
      'code-review': { onPass: 'reviewed', onFail: 'apply-review', onExhausted: 'reviewed' },
      'apply-review': { onPass: 'code-review' },
    },
  },
},
```

Then call it from each graph of the file's `pipelines`, wiring its exits:

```ts
feature: {
  delivery: {
    graphs: {
      backend: {
        steps: {
          implement: { onPass: 'review' },
          review: { segment: 'review', exits: { reviewed: 'ready-for-review' } },
          'ready-for-review': { segment: 'ready-for-review', exits: { ready: 'DONE' } },
        },
      },
      frontend: {
        steps: {
          implement: { onPass: 'review' },
          review: { segment: 'review', exits: { reviewed: 'merge' } },
          merge: { segment: 'merge', exits: { merged: 'DONE' } },
        },
      },
    },
  },
},
```

Each call has its own steps (`review--code-review`) and failure budgets.

## Run different kinds of work through named pipelines

Say the repo ships features and bugfixes, which share neither their upstream steps nor their ticket graphs. Declare a pipeline for each ([ADR-0045](../adr/0045-named-pipelines.md)):

```ts
import { definePipelines } from '@theodo/bernard/config'

export default definePipelines({
  pipelines: {
    feature: {
      upstream: {
        start: 'spec',
        steps: {
          spec: { onPass: 'spec-review' },
          'spec-review': { gate: true, onPass: 'plan', onChanges: 'spec' },
          plan: { onPass: 'tickets' },
          tickets: { onPass: 'DELIVER' },
        },
      },
      delivery: { graphs: { ticket: { /* … */ } } },
    },
    bugfix: {
      upstream: {
        start: 'triage',
        steps: {
          triage: { onPass: 'tickets' },
          tickets: { onPass: 'DELIVER' },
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
- An upstream graph ends at `DELIVER`, from its `tickets` step, or at `DONE`, which [ends the feature without tickets](../overlay/pipeline.md#end-the-feature-without-tickets). A review is a gate step ([ADR-0071](../adr/0071-how-upstream-is-written.md)).

## End a graph

`DONE` follows one of three endings, and every ticket graph and every `downstream` has exactly one ([ADR-0056](../adr/0056-how-a-ticket-ends.md)):

```ts
// The factory lands the ticket on its merge target
merge: { segment: 'merge', exits: { merged: 'DONE' } },

// The team merges the ticket's pull request
'ready-for-review': { segment: 'ready-for-review', exits: { ready: 'DONE' } },

// A graph that lands no code, such as a spike: the `report` skill says what it found
report: { onPass: 'DONE' },
```

- `merge` and `ready-for-review` are core segments: [override one](#override-a-core-segment) by declaring a segment of the same name.
- The config load refuses a graph where `DONE` follows anything else, a gate included.
- A ticket that ends on `ready-for-review` is not known to be merged, so its dependents stack on its branch.

To merge after a human approved, write the gate between the two:

```ts
'ready-for-review': { segment: 'ready-for-review', exits: { ready: 'human-review' } },
'human-review': { gate: true, onPass: 'merge', onChanges: 'apply-review' },
merge: { segment: 'merge', exits: { merged: 'DONE' } },
```

To end the feature differently, write the pipeline's [`downstream`](../overlay/pipeline.md#the-downstream). It runs once every ticket is done, and ends on one of the same three. By default, it opens the feature's pull request; this one lands the feature:

```ts
downstream: {
  start: 'sync',
  steps: {
    sync: { segment: 'sync', exits: { synced: 'merge' } },
    merge: { segment: 'merge', exits: { merged: 'DONE' } },
  },
},
```

## Override a core segment

A project with no forge, or with its own way to land, changes a step of a segment. Declare a segment of the same name in the `segments` of `.factory/pipelines.ts`, and spread the core's, `MERGE_SEGMENT` or `READY_FOR_REVIEW_SEGMENT`, down to the step you change:

```ts
import { definePipelines, MERGE_SEGMENT } from '@theodo/bernard/config'

export default definePipelines({
  segments: {
    merge: {
      ...MERGE_SEGMENT,
      steps: { ...MERGE_SEGMENT.steps, land: { ...MERGE_SEGMENT.steps.land, command: 'pnpm land' } },
    },
  },
})
```

<details>
<summary>The rules, and how to run a script instead</summary>

- The spread is plain JavaScript: the load merges nothing, and the segment you declare replaces the core's whole. Writing every step yourself, without the constant, works the same way.
- A step runs a `command` or a `script`, never both. To swap the command for a script of `.factory/scripts/`, leave `command` out of the spread, as the demo does: `const { command, ...land } = MERGE_SEGMENT.steps.land`, then `land: { ...land, script: 'land.sh' }`.
- Keep the segment's exits: `merged` for `merge`, `ready` for `ready-for-review`. The graphs call it by its name.
- The script reads `BERNARD_REQUEST`, and answers with the exit code and the `result.json` of the command it replaces: `0` passed, `1` with a `failureClass` (`conflict`, `uncommitted`, `ci-red`), `75` blocked ([ADR-0036](../adr/0036-what-the-cores-merge-and-ready-for-review-do.md), [ADR-0052](../adr/0052-what-a-command-step-is.md)).

</details>
