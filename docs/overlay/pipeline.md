# Pipeline

A pipeline is the steps a feature goes through, from its specification to its pull request. The core has one ready: write `.factory/pipelines.ts` only to change it.

**I want to…**

- [declare a pipeline](#declare-a-pipeline), then [run it](#run-a-pipeline)
- [limit what a step may write](../recipes/graphs.md#restrict-what-a-step-may-write)
- [change the steps before the tickets](#the-tickets-step), or [those of a ticket](#the-delivery-graphs)
- [choose who merges](#how-a-graph-ends)
- [change how the feature ends](#the-downstream)
- [share steps between graphs](segments.md)

Each kind of step, and its fields, are on the [Steps](steps.md) page. The [recipes](../recipes/graphs.md) give ready-made changes.

## Declare a pipeline

In `.factory/pipelines.ts`:

```ts
import { agent, definePipelines, interactive } from '@theodo/bernard/config'
import { tickets } from '@theodo/bernard/prompts'
import { plan } from './prompts/plan.js'

export default definePipelines({
  pipelines: {
    feature: {
      upstream: {
        start: 'plan',
        steps: {
          plan: interactive(plan(), { description: 'Plan a feature with the developer.', onPass: 'tickets' }),
          tickets: agent(tickets(), { onPass: 'DELIVER' }),
        },
      },
    },
    bugfix: { baseBranch: 'develop' },
  },
})
```

**Check it worked:** `bernard pipeline` draws each pipeline under its name, or only the one `--pipeline` names.

The file takes three keys:

| Key | Default | What it sets |
|---|---|---|
| `pipelines` | required | The pipelines, at least one, each under a kebab-case name ([IDR](../idr/pipeline-graph.md#the-pipeline-of-a-run)). |
| `segments` | the core's | The chains of steps the graphs share: [Segments](segments.md). |
| `handoffs` | `{}` | The fields a step hands off to the next: [handoffs](steps.md#handoffs). |

Every field of a pipeline is optional. [The pipeline](../pipeline.md) draws the default:

| Field | Default | What it sets |
|---|---|---|
| `feature` | `required` | `generated` names a feature left out after the pipeline and the date: [recipe](../recipes/graphs.md#run-a-pipeline-with-no-feature-to-name). |
| `upstream` | `tickets → DELIVER` | The graph before the delivery: [below](#the-upstream-graph). |
| `delivery` | the core's graph, which ends on `merge` | The graphs a ticket goes through, and where its pull request goes: [below](#the-delivery-graphs). A `per-ticket` pipeline declares its graphs. |
| `downstream` | `sync → ready-for-review → DONE` | The graph that ends the feature: [below](#the-downstream). |
| `baseBranch` | `main` | The branch the feature branches start from and merge into. |
| `scopes` | none | The paths each step may write, as globs: `{ implement: { write: ['src/**'] } }`. |
| `decisions` | `block` | What an agent step's [decisions](../recipes/operate.md#confirm-or-change-the-decisions-of-a-step) do: `block` waits for a human, `decide-and-log` logs them and goes on. |
| `maxCrashes` | `2` | How many times a crashed step is rerun. |
| `maxSilence` | `15m` | How long a session may write nothing before the run stops it, such as `90s`, `20m` or `1h`. |
| `commandTimeout` | `10m` | How long a [command step](steps.md#run-a-command) may run, unless it sets its own `timeout`. |

<details>
<summary>More on <code>scopes</code></summary>

- A scope is keyed by the step's id, `<call>--<step>` for a step of a segment call. Two steps that run one prompt each have their own.
- A step without a scope may write anywhere, unless it is a [lane](steps.md#run-steps-at-once) beside one that has a scope. A change outside its scope is restored and fails the step, unless it returned `blocked` ([IDR](../idr/write-scope.md)).
- The check is a step of its own: a git failure in it blocks the step with the git error, and a retry checks again without rerunning the session.
- `bernard resume --allow` widens the scopes of one ticket's steps, without changing the config ([recipe](../recipes/operate.md#let-a-step-write-outside-its-scope)).
- On Claude Code, a step that may write `.factory/**` also writes the generated files, as the sync hook renders them after each edit: give it `.claude/**` too ([IDR](../idr/overlay-and-harness-rendering.md#the-sync-hook)).

</details>

<details>
<summary>More on <code>maxSilence</code></summary>

- The run stops the attached process, or its `tmux` session, whatever the runner's `supervisor`. The step crashes with `the session wrote nothing for 15 min`, and is rerun under `maxCrashes`.
- Only the time the machine running the run is awake counts: a laptop that sleeps does not make a step silent.
- A tool call that runs for minutes keeps the session writing its progress.
- A working copy the runner cannot reach counts as silent too: a dropped poll only delays the next.
- Before a step starts, the run stops any step a stopped run left running in the working copy, under either supervisor.

</details>

<details>
<summary>More on <code>baseBranch</code></summary>

- A feature's tickets start from and merge into its feature branch, unless [`delivery.pullRequests`](#the-pull-request-mode) is `per-ticket`: then they start from and target this branch. A [stacked ticket](#the-pull-request-mode) starts from its blocker's. A resumed run keeps the one it started with.

</details>

<details>
<summary>How the file is loaded</summary>

- bernard validates it with the config, as one: a step can name a model tier of the config, and `defaultPipeline` a pipeline of the file. An error names the file at fault.
- `pipelines`, `segments` or `handoffs` in `factory.config.ts` fails the load, naming `.factory/pipelines.ts`. The local config cannot declare them either, and this file takes no other key.
- It may also be `.mts`, `.js` or `.mjs`. `definePipelines` only types it.

</details>

## Run a pipeline

```sh
bernard run my-feature --pipeline bugfix
```

- Without the flag, `defaultPipeline` of the config runs. With neither, `bernard run` asks for the pipeline at a terminal, then for the feature when that pipeline needs one, and elsewhere lists the declared pipelines.
- A project without `.factory/pipelines.ts` runs the core's, named `default`. Every project also has the core's [`optimise`](../recipes/operate.md#suggest-improvements-to-your-overlay-from-past-runs) and [`maintenance`](../recipes/maintenance.md), with nothing to declare, which [name their feature](../recipes/graphs.md#run-a-pipeline-with-no-feature-to-name).
- A feature resumes on the pipeline its record names. The record and the viewer show the name.
- The record holds each agent step's prompt by its params, never its text, and its subagents by their names. A resume checks that each recorded agent step is still an agent step in the config, with the same params and the same subagents, and refuses the record otherwise, or one written before steps carried their prompt: run that feature afresh. A prompt's text is not recorded, so a resume does not detect an edit to a prompt's source, nor one prompt swapped for another with equal params.

## The upstream graph

The steps before the delivery. By default it is the [`tickets` step](#the-tickets-step) alone, which cuts the feature from the documents already in its folder, and from its tracker issue when the run started from one. Declare yours to write those documents in the run, such as a `plan` step.

It has a `start`, its `steps`, and an optional `description` and `maxFailures` (2 by default), like a delivery graph ([IDR](../idr/pipeline-graph.md#checks-at-load)):

- It ends at `DELIVER`, which hands the feature to its tickets, or at `DONE`, which [ends the feature](#end-the-feature-without-tickets) with no ticket.
- The review of a document is a gate of its own, such as `spec-review` after `spec`.
- It alone takes [interactive steps](steps.md#work-with-a-human-in-their-harness).
- The runner works in a worktree or a workspace cut from the [base branch](runner.md#change-the-base-branch): commit the documents you wrote yourself there before the run, and push them for Coder.

### End the feature without tickets

An analysis, an audit or a scope check with nothing to do delivers no ticket: its upstream reaches `DONE`, which follows one of the [endings](#how-a-graph-ends), as in a delivery graph:

```ts
audit: agent(audit, { onPass: 'audit-review' }),                          // start: 'audit', your prompt
'audit-review': { gate: true, onPass: 'report', onChanges: 'audit' },
report: agent(report(), { onPass: 'DONE' }),                              // the core's prompt
```

- `DONE` ends the feature: no ticket is tracked or delivered, and the [downstream](#the-downstream) does not run: `bernard pipeline` and the viewer leave it out. The feature's tracker issue moves to done. The ending runs on the feature's branch: `merge` lands the feature, `ready-for-review` opens its pull request, `report` leaves what was pushed unmerged.
- A graph without a `tickets` step must reach `DONE`. A graph with one may reach `DONE` too, such as a scope check that passes to `DONE` when there is nothing to do and to `tickets` otherwise.

### The `tickets` step

An upstream graph has a step named `tickets` if and only if it reaches `DELIVER`, and that step alone reaches it. It runs the core's prompt, yours, or a command:

```ts
tickets: agent(tickets(), { onPass: 'DELIVER' }),                         // the core's prompt
tickets: agent(bugfixTickets(), { onPass: 'DELIVER' }),                   // your prompt
tickets: { command: 'bernard optimise tickets', onPass: 'DELIVER' },      // a command
```

<details>
<summary>What the step writes, and who reads it</summary>

- It keeps its id and its handoff, `tickets`: the record, the tracker and the viewer find it there.
- A command writes the feature's tickets in place of a session: its `result.json` handoff carries the `tickets`, as a session's does. The core's `optimise` pipeline declares one.
- The step may write no ticket, with an empty `tickets` list, when the pipeline's `downstream` ends on `report`, as the core's `maintenance` does: the feature goes straight to its downstream. With another ending, an empty list is an `invalid-tickets` failure: there would be nothing to open a pull request on.
- Every step of a ticket reads the handoff of the `tickets` attempt that created it, the last one that passed, in the folder its request names in `ticketsHandoffDir` ([ADR-0063](../adr/0063-where-a-runs-records-are-stored.md)). It holds the fields `handoffs.tickets` adds to the core's, or the `handoff` of a command's `result.json`.

</details>

<details>
<summary>When it fails</summary>

- Like any upstream step, it reruns up to its `maxFailures`, then takes its `onExhausted`: `BLOCK` by default, which parks the feature for a retry. One that crashed with its crashes spent waits in `failed` for a `retry`.
- A command's `onFail` can route the `invalid-tickets` failure to an earlier step ([IDR](../idr/pipeline-graph.md#the-tickets-and-their-graphs)).

</details>

<details>
<summary>What the config load refuses</summary>

Each refusal names the step and its field, as `upstream.steps.tickets.handoff`:

- a graph with no `tickets` step and no step reaching `DONE`, or whose `tickets` step does not reach `DELIVER`;
- a `DONE` that follows no [ending](#how-a-graph-ends), a gate included, or two different endings;
- a ticket graph that ends on `ready-for-review`, and a [`per-ticket`](#the-pull-request-mode) pipeline that declares no `delivery.graphs`, or a graph with no `steps`: the default graph ends on `merge`, which would land on the base branch with no human review;
- a step other than `tickets` that reaches `DELIVER`;
- a `tickets` step that is a gate, an `interactive` step, a segment call or a parallel step, or sits in a segment or a lane;
- a `tickets` step whose `handoff` is not `tickets`;
- an `interactive` step that sets a `model`, an `effort` or a `handoff`, or is a lane of a parallel step;
- a step id of `upstream` used again in a delivery graph or in the downstream. When upstream and one of them end on `report`, one calls a [segment](segments.md#declare-a-segment) whose step is named `report`;
- a `tickets` field on the pipeline itself.

</details>

## The delivery graphs

The steps of a ticket. Without `delivery.graphs`, every ticket goes through the core's graph, `ticket`, which ends on `merge`: the team reviews the code once, in the feature's pull request. Setting it replaces that graph, so write every step:

```ts
delivery: {
  graphs: {
    ticket: {
      steps: {
        implement: agent(implement(), { onPass: 'validate' }),
        validate: agent(validate(), { onPass: 'merge', onFail: 'implement' }),
        merge: { segment: 'merge', exits: { merged: 'DONE' } },
      },
    },
  },
},
```

| Field | Default | Meaning |
|---|---|---|
| `steps` | required | The [steps](steps.md), and where their results go. |
| `start` | `implement` | The first step. |
| `maxFailures` | `2` | The failures a step may have before its budget is spent. |
| `description` | none | Which tickets go through this graph. Required with several graphs. |

<details>
<summary>How a ticket is sent to one of several graphs</summary>

- Write a graph's `description` as the rule that sends a ticket to it: what it is for, and what it excludes or depends on ([ADR-0028](../adr/0028-several-ticket-flows-in-one-pipeline.md)).
- The `tickets` step reads each graph from its request: its name, its description, its steps in order with the paths each may write, and its ending. It writes the graph that fits in the ticket's `graph` field ([IDR](../idr/pipeline-graph.md#the-tickets-and-their-graphs)).
- A ticket that names none, or an unknown one, fails the step, which runs again with the declared graphs as feedback.

</details>

<details>
<summary>What the config load checks in every graph</summary>

- Every target exists, and every step is reachable from `start`.
- The `onPass` edges reach `DONE`, which follows [one ending](#how-a-graph-ends).
- Every agent step's prompt is a prompt or text, its params valid, and the tier it names has a model. The tiers of a step's subagents are not checked: on GitHub Copilot, they run on the harness's default model.

</details>

<details>
<summary>A lighter review for docs and demo tickets</summary>

- A graph whose review is a [parallel step](steps.md#run-steps-at-once) of a command step, which runs the checks and the demos, and an agent step with no write scope, which proofreads: a failure of either goes back to one writer.
- With `onExhausted: 'merge'`, its ticket merges with its findings left once the review spent its failures; with none, it blocks ([recipe](../recipes/review-and-prompts.md#review-docs-and-demo-tickets-apart)).

</details>

### The pull request mode

`delivery.pullRequests` says where a ticket's branch starts from and where its pull request goes ([ADR-0051](../adr/0051-where-a-tickets-pull-request-goes.md)):

| Mode | A ticket starts from and targets | The feature's pull request holds |
|---|---|---|
| `per-feature` (default) | its feature branch | all the code |
| `per-ticket` | the pipeline's `baseBranch` | the plan and the tickets only |

<details>
<summary>Dependents, <code>merge</code> and resumed runs</summary>

- A ticket starts from its merge target once every ticket it depends on is `DONE` and each one that ends on `merge` has landed, never from a ticket's branch ([ADR-0080](../adr/0080-what-a-ticket-shares-when-it-ends.md)). With `per-ticket`, a graph that ends on `merge` lands its tickets on the base branch itself, so such a pipeline declares its graphs.
- With `per-ticket`, a ticket's working copy gets the feature's plan and tickets as files git ignores, so its pull request does not hold them.
- The run records the setting with the pipeline, so a resumed run keeps it. `bernard pipeline` prints it under each pipeline.

</details>

## How a graph ends

`DONE` follows one of three endings, and a graph has exactly one ([ADR-0056](../adr/0056-how-a-ticket-ends.md)). A ticket ends on what it shares with the tickets that depend on it, `merge` or `report`; a feature ends on any of the three ([ADR-0080](../adr/0080-what-a-ticket-shares-when-it-ends.md)):

| Ending | Ends | What it shares | What it does |
|---|---|---|---|
| `merge` | A ticket, a feature | Its code | Lands the branch on its target, with no pull request. The core's default for a ticket. |
| `report` | A ticket, a feature | What it learned | An agent step named `report`, such as `agent(report(), { onPass: 'DONE' })`, which lands no code. Its dependents read its handoff. |
| `ready-for-review` | A feature only | Nothing in the run | Opens the pull request, or updates it, waits until it is green and has no conflict, and takes it out of draft. The core's default for the downstream. |

A ticket follows `ready-for-review` with a gate and `merge`, so the team reviews it before it lands, or with `report`, so the pull request is left to the team and the run goes on without its code ([recipe](../recipes/graphs.md#end-a-graph)).

<details>
<summary>More on each ending</summary>

- **`merge`** lands on the feature's branch, or on the base branch with `per-ticket`. The checks it waits for are those a push triggers in your CI.
- **`ready-for-review`** is a step like any other in a ticket graph, never its ending. An approved gate then `merge` lands the ticket, and with no human at the gate, one that approves itself, nobody reviewed it. When the team merged the pull request on the forge, `merge` finds the branch landed and passes.
- **`report`:** what the steps before it pushed stays unmerged on the remote. A ticket that depends on it gets its report, never its code, in the folder its request names in `reports` ([recipe](../recipes/graphs.md#give-a-ticket-the-report-of-a-spike)). The core's `maintenance` ends its tickets on `report` through the core segment `ticket-report`, as its downstream has a step `report`. Give it your own prompt to reach outside the repo, such as a message on Slack.
- The elements that lead to `DONE` are each a call to a core segment, or an agent step named `report`, and all name the same ending. The config load refuses anything else, a gate included.
- The feature's pull request is opened by the [downstream](#the-downstream), not by its tickets, or by an upstream that [ends the feature](#end-the-feature-without-tickets) on `ready-for-review`.

</details>

## The downstream

Once every ticket is `DONE`, the downstream ends the feature, on its branch. By default it opens the feature's pull request to the `baseBranch`. To land the feature instead:

```ts
downstream: {
  start: 'sync',
  steps: {
    sync: { segment: 'sync', exits: { synced: 'merge' } },
    merge: { segment: 'merge', exits: { merged: 'DONE' } },
  },
},
```

Start with `sync`: it brings in what the tickets landed. Without it, the next steps read a stale copy. It ends on one of the three [endings](#how-a-graph-ends), like a delivery graph.

<details>
<summary>What the feature's pull request says</summary>

- Its description is rewritten whole on each run, from the `featureSection` of the `describe` handoff. Its title is `featureTitle`, set at creation only. The slot `feature.closes` writes the line that closes the feature's issue. Its screenshots paragraph shows the images a ticket's step pushed to a branch, when the step's handoff names the branch and the files.
- The handoff's `description` is a union on `kind`: `{ kind: 'ticket', title, body }` for a ticket's own pull request, `{ kind: 'feature', featureTitle, featureSection, featureCloses? }` for the feature's. One that lacks a field of its kind fails the step's answer.

</details>

The viewer draws the downstream with its attempts.
