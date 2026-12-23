# Operate a run

Step in on a feature that is under way, or learn from the ones already merged.

**I want to…**

- [stop a ticket that goes the wrong way](#block-a-ticket-by-hand), then run it again
- [run a ticket again from another step](#retry-from-another-step)
- [start a ticket afresh](#start-a-ticket-afresh), without wiping the feature
- [let a step write outside its scope](#let-a-step-write-outside-its-scope), for one ticket
- [confirm or change what an agent decided](#confirm-or-change-the-decisions-of-a-step), or let a run go on without waiting
- [improve my overlay from past runs](#suggest-improvements-to-your-overlay-from-past-runs)

## Block a ticket by hand

The run must be stopped or stalled first. Then park the ticket, or the whole feature, with a reason:

```sh
bernard block my-feature --ticket 02 --reason "the API contract changed, see the thread"
bernard block my-feature --reason "waiting for the security review"
```

Once it is fixed, run the parked step again, in a fresh session:

```sh
bernard resume my-feature -t 02 --retry
```

**Check it worked:** `bernard status` prints `<step> blocked by a human: <reason>`, and the command that revives it.

> [!NOTE]
> `bernard resume` without `--retry` leaves a block in place and starts nothing.

<details>
<summary>What a block parks, and what a retry revives</summary>

- With `-t, --ticket <id>`, it parks one ticket, whatever its step was doing, a gate included.
- Without it, it blocks the feature: its upstream step is parked, or, during delivery, no ticket starts and the tickets that run are parked. A ticket blocked by hand before stays as it is.
- `--retry` runs the parked step from scratch, as its next attempt. Without `-t`, it revives the feature and the tickets it parked, not those blocked by hand.
- A block counts as no failure. `--reason` must not be blank: it is recorded with the block. `-C <project>` picks the project, as for the other commands.

</details>

<details>
<summary>When a block is refused</summary>

- The ticket is done, not started or already blocked by a human, or the feature has nothing left to block.
- Another process drives the feature: the refusal names it. Stop it, with the viewer's Stop, or wait for it to stall. `bernard block` takes the feature's lock, like `bernard resume` (ADR-0046).
- The feature's run session drives it on its run host, such as its Coder workspace: the refusal names the process, the run session and the host. A run host that cannot tell who drives the feature is refused too.
- A feature with no run host to follow, such as no running workspace, is blocked.

</details>

### Retry from another step

Run another step of the ticket's graph instead, on the same branch:

```sh
bernard resume my-feature -t 02 --retry --from apply-review
```

In the viewer, *Relancer* has a dropdown of the same steps.

<details>
<summary>What <code>--from</code> does, and when it is refused</summary>

- The latest failure is routed to the step, and the failure budgets of the parked step and of that one are refilled ([ADR-0067](../adr/0067-how-a-parked-ticket-is-retried-from-another-step.md)).
- It works for a ticket parked in `BLOCK`, or left failed or blocked by a step, and needs `-t`.
- It is refused for a step that is no run step of the graph, with the steps there are.

</details>

<details>
<summary>When a run stops during a retry</summary>

- The step shows `<step> #<n> left by a stopped run after its retry, no result recorded` in `bernard status`, whichever branch holds the furthest copy of the record.
- A second `--retry` is refused, naming `bernard resume my-feature`, which rejoins the step: it follows its step session while it runs, or reads the outcome it left in its step folder, and records its result.
- Only a step the runner cannot find is recorded as a crash and runs again.
- At a terminal, the refused `--retry` asks `Rejoin <step> #<n>? [Y/n]` and does the same.

</details>

## Start a ticket afresh

When a ticket's code is no use but the rest of the feature is fine:

```sh
bernard run my-feature -t 02 --fresh
```

> [!WARNING]
> The ticket's working copy goes, and its branch is reset to its base branch. The started tickets that depend on it are reset too: `bernard run` lists them and asks first.

<details>
<summary>What is kept, and what is reset</summary>

- A `fresh` line in the ticket's record sends it back to the start of its graph, with its failure counts, blocks and allowances forgotten ([Fresh start](../glossary/pipeline.md)).
- Its earlier attempts stay in its record and in its step folders, and the new ones are numbered after them.
- The other tickets keep their branches, working copies and records. The feature carries on from its records, as `bernard resume` does, in its run session.

</details>

<details>
<summary>When it is refused, and how to restart the whole feature</summary>

- It is refused while another process runs the feature, for a ticket that is done or has not started, and for a feature with no record.
- Without a terminal, it is refused when other tickets would be reset, unless you pass `-y`.
- `bernard run my-feature --fresh`, with no `-t`, clears every record of the feature and runs it from the start.

</details>

## Let a step write outside its scope

A step that writes outside its scope fails with the class `out-of-scope-write`, and its file is restored. To allow the path for that ticket:

```sh
bernard resume my-feature -t 02 --allow .github/workflows/ci.yml
```

`bernard status` prints this command with the paths filled in. The viewer's *Autoriser et relancer* button sends the same. To allow it for every ticket, change [`scopes`](graphs.md#restrict-what-a-step-may-write) instead.

<details>
<summary>What <code>--allow</code> does</summary>

- It puts the allowed files back in the ticket's working copy, then the step runs again as its next attempt ([ADR-0060](../adr/0060-how-a-human-allows-a-step-to-write-outside-its-scope.md)). A file you did not allow stays lost.
- It takes paths or globs, and widens the scope of every scoped step of that ticket. It changes neither `.factory/` nor the pipeline the run started with.
- It needs `-t`, and is refused for a ticket that waits on no retry.

</details>

<details>
<summary>Where the restored writes are kept</summary>

- In a patch in the attempt's folder, `.pipeline/<ticket>/<step>-<n>/out-of-scope.patch`, or `out-of-scope-<n>.patch` for the latest when a crash retry saved again ([ADR-0014](../adr/0014-what-a-step-may-change.md)).
- Binary files are left out of it: it is empty when every file was binary.
- A step that returned `blocked` has its writes restored and kept as a patch too ([ADR-0059](../adr/0059-the-scope-check-is-a-step-of-its-own.md)).
- A step blocked by a scope check whose git calls kept failing restored nothing: its writes stay in the working copy, there is no patch, and `--allow` only widens the scope.

</details>

<details>
<summary>When the patch does not apply</summary>

- Before anything is recorded, the patch must still apply. If the file changed in the working copy since, the resume stops naming the conflicting files. If the patch is missing, it stops too.
- A run that dies after the line is recorded and before the files are put back leaves an allowance whose files are missing. Apply the latest saved patch by hand in the ticket's working copy, unless it is empty: `git apply .pipeline/<ticket>/<step>-<n>/out-of-scope.patch`.

</details>

## Confirm or change the decisions of a step

Every agent step logs the decisions the request and the documents did not settle: the question, its choice, why, and the other options. Under the pipeline's default `decisions: 'block'`, a step that logs one waits, so each agent step of a graph with no gate can stop the run ([ADR-0081](../adr/0081-how-an-agents-decisions-are-recorded-and-confirmed.md)).

```sh
bernard resume <feature> -t <id> --keep                    # keeps every choice: the step goes on by its own result
bernard resume <feature> -t <id> --answer vat=included     # once per decision: the step runs again with the answers
```

**Check it worked:** the run prints `decision kept by a human` for each one kept, or `decision changed by a human` and the step's next attempt. The viewer's dialog of a waiting step offers the same two.

- Drop `-t <id>` for a step of the feature's upstream or downstream.
- A step that kept its choices leaves by its own result: one that also failed still takes its failure route.
- A later step's request holds the decisions already taken for its feature and its ticket, with the human's answer.

<details>
<summary>Let a run go on without waiting</summary>

In `.factory/pipelines.ts`, `decide-and-log` logs the decisions as taken alone and goes on, as the core's `optimise` and `maintenance` pipelines do:

```ts
export default definePipelines({
  pipelines: {
    feature: { decisions: 'decide-and-log' },
  },
})
```

**Check it worked:** `bernard pipeline` says, under _Inside a step_, that an agent step that logs decisions goes on.

</details>

<details>
<summary>Tune which decisions a step logs</summary>

The [slot](../overlay/prompts.md#slots) `decisionThreshold` says which choices are worth logging. Extend it in `.factory/slots.ts`:

```ts
import { fillSlots } from '@theodo/bernard/config'
import { coreSlots } from '@theodo/bernard/prompts'

export const slots = fillSlots({
  decisionThreshold: `${coreSlots.decisionThreshold} Always log a new dependency.`,
})
```

The digest's [profile of a step](../observability.md#what-the-records-hold) says how often a human keeps its choices: a step whose choices are mostly kept logs more than it needs.

</details>

## Suggest improvements to your overlay from past runs

Bernard reads the records of your merged features, finds what cost the most, and opens a pull request of small changes to `.factory/` ([ADR-0055](../adr/0055-how-the-factory-suggests-its-own-improvements.md)):

```sh
bernard run --pipeline optimise
```

It names the feature `optimise-<date>`, on the UTC date, as [`maintenance`](maintenance.md) does.

It makes at most 3 changes a run, aimed at about 80% of the cost. You review the pull request like any other.

- A change is the smallest that removes a cause: a line of a slot, a prompt's params, the source of one of your prompts in `.factory/`, a scope, a script, a handoff field, a step's `model` or `effort`.
- It never edits a core prompt. When params and slots cannot remove a cause, it rebuilds the step's graph or segment in `.factory/pipelines.ts` with a prompt of the project.

<details>
<summary>Run it at the end of each feature instead</summary>

Call the segment just before the ending of a graph that runs once per feature, such as a closing ticket, and scope its step:

```ts
scopes: {
  'optimise--optimise': { write: ['.factory/**', '.claude/**', 'docs/features/*/optimise.json'] },
},
delivery: {
  graphs: {
    closing: {
      steps: {
        // …
        optimise: { segment: 'optimise', exits: { done: 'merge' } },
        merge: { segment: 'merge', exits: { merged: 'DONE' } },
      },
    },
  },
},
```

- **Once per feature:** the digest skips a feature only once an `optimise.json` that matches the schema is on a base branch. In a graph that runs several times, each ticket would analyse the same features again.
- **The scope:** a call's steps take the scope of their pipeline. Without it, the session writes anywhere.
- **The folders:** `.claude/**` is Claude Code's. Put `.pi/**` on Pi, `.github/agents/**` and `.github/skills/**` on GitHub Copilot. The `optimise` pipeline sets its own scope.

</details>

<details>
<summary>What the pull request says</summary>

- A ranking table, `Rank · Cause · Action · Cost`, with a bar of emoji per cause and a row where the 80% cut falls.
- A proposal per cause acted on: its root cause, two findings cited by their `handoff.json`, its diff, its trade-off and what to watch.
- A table of the follow-ups.
- A cause only an engine change fixes comes as a drafted issue, or a drafted addition to the open issue that already covers it: you file it yourself.

</details>

<details>
<summary>What counts as a cause, and how it ends</summary>

- The causes are ranked by the attempts, crashes and review rounds they cost. Each has a `key`, such as `failure:validate:acceptance-gap` or `review:code-review:review-tests:tests`, the same from one run to the next.
- A failed code review is split: each `reviewer`, `category` and `rule` of its blocking and major findings is a cause of its own, sharing the attempt.
- Each step's usage, model and effort is profiled too: the `optimise` step challenges the slowest with a cheaper `model` or a lower `effort`.
- The profile also gives each step's CPU time and peak memory, one row per runner, platform and method, so that figures measured differently never mix ([An attempt's machine usage](../observability.md#an-attempts-machine-usage)).
- A major cause ends `changed`, `issue`, `fixed` or `unproven`. It ends `none` only past the 3 changes of a run, or when its follow-up expired. A minor cause not acted on ends `none` too.

</details>

<details>
<summary>How the next runs follow up a change</summary>

Each cause recorded `changed` or `unproven` is followed from the day its change merged:

- `resolved`, once its step ran 3 attempts with no failure by it;
- `recurred`, back among the causes, when one failed by it;
- `expired`, when 3 runs went by without 3 attempts.

</details>

<details>
<summary>Which features are analysed, and what is recorded</summary>

- A feature whose folder holds, on the base branch, an `optimise.json` that matches today's schema is not analysed again. A pull request left unmerged leaves its features for the next run.
- Each `optimise.json` holds `{ analysedAt, causes }`, its `analysedAt` the same in every file of one run, each cause with its `key`, `rank`, `action` and the fields of that action.
- A feature whose `optimise.json` does not match the schema, one an older version wrote or a damaged one, is analysed as if it had none: the digest lists it among its features, ignores the causes the file held, and the next `optimise` run replaces the file. A cause the new file records `changed` with no `since` is followed from the last commit of the base branch that added or modified the file.
- `bernard optimise digest` prints what the `optimise` step reads.

</details>
