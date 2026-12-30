# Steps

A graph is made of steps, and each says where it goes next. There are five kinds, and every graph takes them: upstream, delivery and downstream.

```ts
steps: {
  implement: agent(implement(), { onPass: 'lint' }),                            // an agent step
  lint: { command: 'pnpm lint', onPass: 'approval', onFail: 'implement' },      // a command step
  approval: { gate: true, onPass: 'merge' },                                    // a gate
  merge: { segment: 'merge', exits: { merged: 'DONE' } },                       // a segment call
}
```

**I want to…**

- [run a session on a prompt](#run-an-agent-step)
- [run a command](#run-a-command), with no model
- [wait for a human](#wait-for-a-human)
- [reuse a chain of steps](#call-a-segment)
- [run steps at once](#run-steps-at-once)
- [work with a human in their harness](#work-with-a-human-in-their-harness), before the tickets
- [pass data to the next steps](#handoffs)

**Check it worked:** `bernard pipeline` draws your graphs.

## Run an agent step

An agent step runs a harness session on a prompt: `agent(prompt, options)`, imported from `@theodo/bernard/config` ([IDR](../idr/overlay-and-harness-rendering.md#where-a-prompt-goes)).

```ts
import { agent } from '@theodo/bernard/config'
import { validate } from '@theodo/bernard/prompts'

validate: agent(validate(), { onPass: 'code-review', onFail: 'implement', model: 'fast' }),
```

The prompt is a core one of `@theodo/bernard/prompts`, one you [write](prompts.md#write-a-prompt), or plain text. Its options:

| Option | Default | Meaning |
|---|---|---|
| `onPass` | required | The next step, or `DONE` (`DELIVER` too in `upstream`). |
| `onFail` | itself | Where a failure goes: a step, or a map from failure class to step. |
| `onExhausted` | `BLOCK` | Where it goes once its failure budget is spent: a step, `DONE`, or `BLOCK`. |
| `maxFailures` | the graph's `maxFailures` | Its own failure budget. |
| `model` | the harness's default model | The tier of its session: `fast`, `balanced` or `deep` ([models](../overlay.md#choose-the-models)). |
| `effort` | the tier's, else the harness's default | Its reasoning effort: `low`, `medium`, `high`, `xhigh` or `max`. Claude Code only. |
| `handoff` | the one of its name, else `{ summary }` | The [handoff](#handoffs) it answers with, whatever prompt it runs. |
| `subagents` | none | The [subagents](prompts.md#subagents) its session may launch, such as `coreReviewers`. |

<details>
<summary>Route a failure by its class</summary>

The classes of the `onFail` map, but `default` and `out-of-scope-write`, are the ones the session is told to return, in its request's `failureClasses` ([IDR](../idr/failures-and-human-events.md#what-a-step-ends-on)). Any other class takes the default route. See the [recipe](../recipes/graphs.md#route-a-failure-by-its-class).

</details>

<details>
<summary>When <code>model</code> or <code>effort</code> fails the load of the config</summary>

- On Pi or Copilot, a tier that `models` leaves out: `"deep" has no model in models.copilot`.
- On Pi or Copilot, any `effort`, unless Copilot is your [local harness](../overlay.md#local-config) over a team on Claude Code: it ignores it. An interactive step takes none either.

</details>

## Run a command

A shell command in the ticket's working copy, with no session and no model ([ADR-0052](../adr/0052-what-a-command-step-is.md)):

```ts
lint: { command: 'pnpm lint', onPass: 'ready-for-review', onFail: 'implement', maxFailures: 2, timeout: '2m' },
```

| Field | Default | Meaning |
|---|---|---|
| `command` or `script` | required, one of them | A shell string run by `bash -c`, or an executable file of `.factory/scripts/`, run by its shebang. |
| `onPass`, `onFail`, `onExhausted`, `maxFailures` | as an agent step | Routing, as above. |
| `timeout` | the pipeline's `commandTimeout`, `10m` | A duration such as `90s`, `2m` or `1h`. Past it, the step crashes. |

Its exit code is its result:

| Exit | Result |
|---|---|
| `0` | Passes. |
| `75` | Blocks. |
| `126`, `127`, a signal or the timeout | Crashes the step: it runs again up to `maxCrashes` times, then parks. |
| any other code | Fails it with the class `default`. |

<details>
<summary>Read the request, and write a handoff</summary>

- The command reads `BERNARD_REQUEST`, the path of the request's JSON, and `BERNARD_HANDOFF_DIR`, where the step's handoff goes.
- In a ticket's step, the request's `ticketsHandoffDir` is the folder of the [`tickets` step](pipeline.md#the-tickets-step)'s `handoff.json`.
- In the step of a ticket that depends on tickets ending on `report`, the request's `reports` lists one `{ ticket, step, handoffDir }` each: `handoffDir` is the folder of that report's `handoff.json` ([ADR-0080](../adr/0080-what-a-ticket-shares-when-it-ends.md)).
- A `result.json` in `BERNARD_HANDOFF_DIR` adds `{ "failureClass", "handoff", "error" }`, all optional and nothing else allowed: a malformed one crashes the step.
- Its `handoff`, any object, is committed as the step's `handoff.json`. Its `failureClass` counts on a failure only.

</details>

<details>
<summary>Logs, scope, timeout and scripts</summary>

- Standard output and error are the attempt's log, live.
- A command runs under its write scope (`scopes`), keyed on its id like any step's.
- The timeout kills the command's process group.
- The config load fails on a script that is missing or not executable.

</details>

## Wait for a human

A gate is where a human decides:

```ts
approval: { gate: true, onPass: 'merge', onChanges: 'apply-review' },
```

| Field | Default | Meaning |
|---|---|---|
| `gate` | required | `true`. |
| `onPass` | required | The next step once approved or merged. |
| `onChanges` | none | The step that receives the reviewer's change requests. Without it, the team acts on its review itself. |
| `policy` | `block` | `block` waits for a human; `decide-and-log` approves and logs it. |

A gate cannot come last: put it before the [ending](pipeline.md#how-a-graph-ends).

## Call a segment

A segment is a named chain of steps that graphs share. The core ships the ones that end a graph:

```ts
merge: { segment: 'merge', exits: { merged: 'DONE' } },
```

| Field | Default | Meaning |
|---|---|---|
| `segment` | required | The name of the segment. |
| `exits` | required | Where each exit goes: a step of this graph, `DONE`, or `BLOCK`. Every exit must be wired. |

To declare your own, see [Segments](segments.md).

## Run steps at once

A parallel step runs its lanes at once in the ticket's working copy, then goes on once every lane passed ([ADR-0066](../adr/0066-a-parallel-step-runs-its-lanes-at-once.md)):

```ts
steps: {
  implement: agent(implement(), { onPass: 'checks' }),
  checks: { parallel: ['validate', 'code-review'], onPass: 'ready-for-review', onFail: { validate: 'implement', 'code-review': 'apply-review' } },
  validate: agent(validate(), { model: 'fast' }),
  'code-review': agent(codeReview(), { model: 'deep', subagents: coreReviewers }),
  'apply-review': agent(applyReview(), { onPass: 'checks' }),
  // …
}
```

| Field | Default | Meaning |
|---|---|---|
| `parallel` | required | The lanes, two at least: steps of the graph, of any other kind. |
| `onPass` | required | The next step, once every lane passed. |
| `onFail` | itself | Where a failure goes: a step, or a map from a lane's name to a step. |
| `onExhausted`, `maxFailures` | as an agent step | Its own failure budget, counted once per join. |

> [!WARNING]
> The lanes share one working copy. A lane that writes into a sibling's scope goes unseen, and a read-only lane sees what a writing sibling changes.

<details>
<summary>What a lane may not set</summary>

- No `onPass`, `onFail`, `onExhausted` or `maxFailures`, and no `onChanges` on a gate: a lane takes no route of its own.
- It belongs to one parallel step, and no other step, nor `start`, routes to it. A segment call's exits all lead back to the parallel step.

</details>

<details>
<summary>When a lane fails</summary>

- The others run to their end. Then the first failed lane, in the order of `parallel`, picks the route, and the step it routes to gets the failure of every failed lane.
- A lane with no key in the `onFail` map takes the default route: the parallel step again.
- A step that routes back to the parallel step runs every lane again. A `retry` after a block runs again only the lanes that did not end.

</details>

<details>
<summary>How the lanes' write scopes work</summary>

- One checkpoint serves every lane. Their write scopes (`scopes`) may not overlap: the config load compares the globs and refuses `src/**` next to `src/a/**`.
- A lane with no scope is checked only beside one that has a scope: its write outside its siblings' scopes is then restored.

</details>

## Work with a human in their harness

In `upstream` only, an interactive step runs in the human's own harness, such as a feature's plan written together:

```ts
plan: interactive(plan(), { description: 'Plan a feature with the developer.', onPass: 'tickets' }),
```

- The step carries its prompt, as an agent step does. `bernard sync` renders it as a skill of the step's name, `/plan` on Claude Code, which only a human calls.
- It takes the skill's `description`, required, and its `subagents` and `argumentHint`.
- Two pipelines may have the same step: share it in a `const`. Two that differ under one name fail the config's load.
- It passes to its `onPass` when the human ends it with `--upstream-done`.
- It takes no `model`, `effort` or `handoff`, and cannot be a lane.

## Handoffs

A step ends with its handoff, the fields the next steps read. Add fields to a core one, or declare your own, in `handoffs` of `.factory/pipelines.ts`:

```ts
import { agent, definePipelines, z } from '@theodo/bernard/config'
import { implement, validate } from '@theodo/bernard/prompts'
import { dbMigration } from './prompts/db-migration.js'

export default definePipelines({
  pipelines: {
    feature: {
      delivery: {
        graphs: {
          ticket: {
            steps: {
              implement: agent(implement(), { onPass: 'db-migration' }),
              'db-migration': agent(dbMigration(), { onPass: 'seed' }),
              seed: agent(implement(), { onPass: 'validate', handoff: 'db-migration' }),
              validate: agent(validate(), { onPass: 'merge' }),
              merge: { segment: 'merge', exits: { merged: 'DONE' } },
            },
          },
        },
      },
    },
  },
  handoffs: {
    validate: { bundleSize: z.number().describe('The size of the built bundle, in kB.') },
    'db-migration': { migrations: z.array(z.string()).describe('The migrations the step added.') },
  },
})
```

`.describe()` tells the model what to put in the field. Here, `seed` runs the prompt `implement` but answers with the handoff `db-migration`.

To make sure a field is a URL, declare it with `z.url({ protocol: /^https?$/ })`: the schema refuses anything but an `http://` or `https://` URL, `javascript:` included.

```ts
handoffs: {
  'db-migration': {
    mergeRequest: z.url({ protocol: /^https?$/ }).describe('The merge request the step opened.'),
  },
},
```

The viewer shows as a link any value of a handoff that is wholly an `http://` or `https://` URL, whatever its field: it reads the value, not the schema.

<details>
<summary>Which handoff a step answers with</summary>

- The one it names in its `handoff` option, else the one with the step's name, whatever prompt it runs. The session is constrained by its schema.
- The core declares `implement`, `validate`, `code-review`, `apply-review`, `optimise` and `describe`: the steps of those names answer with them, in a segment too, where a call's copy keeps its name.
- It also declares `prepare`, `ci-fix` and `report`, as `{ summary }`.
- A step with neither hands off `{ summary }` only, and `bernard sync` warns about it, bar the `tickets` step and an interactive step.

</details>

<details>
<summary>What the config load refuses</summary>

- A core handoff's field declared again: you can neither remove nor loosen one.
- A step that names in `handoff` one that neither the core nor `handoffs` declares.
- An entry of `handoffs` no step answers with.
- A handoff name that is not kebab-case, or a schema that does not export to JSON Schema (draft 7).

</details>
