# Segments

A segment is a chain of steps that several graphs share: write it once, and call it from each.

**I want to…**

- [use a segment of the core](#segments-the-core-ships)
- [declare my own](#declare-a-segment)
- [change one of the core's](#replace-a-core-segment)

## Segments the core ships

| Segment | Its steps | Its exit |
|---|---|---|
| `merge` | `prepare` (the `prepare` prompt) → `land` (`bernard merge`) | `merged` |
| `ready-for-review` | `describe` (the `prepare` prompt) → `publish` (`bernard ready-for-review`) | `ready` |
| `sync` | `pull` (`bernard pull`) | `synced` |
| `optimise` | `digest` (`bernard optimise digest`) → `optimise` (the `optimise` prompt) | `done` |
| `ticket-report` | `report` (the `report` prompt), which ends a ticket on `report` beside a downstream that has a step `report` of its own | `reported` |

<details>
<summary>What the core's segments do on a failure</summary>

- In `merge` and `ready-for-review`, a `conflict` or `uncommitted` failure goes back to the agent step, and `ci-red` goes to `ci-fix`, which returns to the command ([ADR-0036](../adr/0036-what-the-cores-merge-and-ready-for-review-do.md)).
- In `sync`, `bernard pull` merges the feature's branch on origin into the feature's working copy, and pushes nothing. A `conflict` or `uncommitted` failure goes to `prepare`, which returns to `pull`.

</details>

`optimise` suggests changes to your overlay from past runs: its [recipe](../recipes/operate.md#suggest-improvements-to-your-overlay-from-past-runs) says how to call it, scope it and read its result.

## Declare a segment

Beside `pipelines`, in `.factory/pipelines.ts`:

```ts
segments: {
  review: {
    start: 'code-review',
    exits: ['reviewed'],
    steps: {
      'code-review': agent(codeReview(), {
        onPass: 'reviewed',
        onFail: 'apply-review',
        onExhausted: 'reviewed',
        subagents: coreReviewers,
      }),
      'apply-review': agent(applyReview(), { onPass: 'code-review' }),
    },
  },
},
```

Then call it from any graph, and say where each exit goes:

```ts
review: { segment: 'review', exits: { reviewed: 'ready-for-review' } },
```

**Check it worked:** `bernard pipeline` draws each graph with the segment's steps in it.

<details>
<summary>What a call does</summary>

- An edge to the call enters the segment at its `start`, and each exit goes to the step the call wires it to.
- Each call runs its own copy of the segment's steps, named `call--step`, with their own failure budgets. A step keeps its handoff in every copy, and its prompt but for the params of the call.
- `params` gives params to one call: each goes to the prompt of the steps that list it in their `takes`. One that no step takes, or that the prompt does not know, is ignored. `merge` and `ready-for-review` take `optimise`: `{ segment: 'merge', params: { optimise: true }, exits: { merged: 'DONE' } }`.

</details>

<details>
<summary>What the config load refuses</summary>

- An unknown segment, and an exit that is not wired or does not exist.
- A param whose value the prompt of a step that takes it refuses.
- `BLOCK` wired to an exit that an edge other than `onExhausted` reaches.
- A problem of the expanded graph: an `onPass` loop through a segment, a call no edge reaches.

</details>

<details>
<summary>The rules of a segment</summary>

- It has a `start` (a step, not a gate), `exits` (at least one name, each different from its steps) and `steps`, agent steps, commands and gates as in a graph ([IDR](../idr/pipeline-graph.md#segment-calls)).
- An edge targets a step of the segment or one of its exits, never `DONE`; `BLOCK` stays an `onExhausted` target. A call in `upstream` exits to steps of the upstream graph.
- A step without `maxFailures` uses the calling graph's. No segment calls a segment.
- Each pipeline's calls are checked on their own against the pool; a segment no pipeline calls is allowed.

</details>

## Replace a core segment

- Declare one of the same name, with the same exits: it replaces the core's whole, and the load merges nothing.
- To change one step, spread `MERGE_SEGMENT`, `READY_FOR_REVIEW_SEGMENT` or `SYNC_SEGMENT`, which `@theodo/bernard/config` exports ([recipe](../recipes/segments.md#override-a-core-segment)). To give a step your prompt, set its `prompt` ([recipe](../recipes/review-and-prompts.md#replace-a-core-prompt)).
- `optimise` cannot be replaced: a segment or a pipeline of that name fails the config load.
