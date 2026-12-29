# Segments

A segment is a chain of steps that graphs call by its name, in `.factory/pipelines.ts`.

**I want to…**

- [share a chain of steps between graphs](#share-a-chain-of-steps-between-graphs)
- [change how the core merges](#override-a-core-segment)

**Check it worked**, after any of them: `bernard pipeline` draws the result.

## Share a chain of steps between graphs

Say two graphs review their tickets the same way. Write the chain once in the `segments` of `.factory/pipelines.ts`, beside `pipelines`, which every pipeline can call ([ADR-0043](../adr/0043-how-ticket-graphs-share-segments.md)):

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

Then call it from each graph of the file's `pipelines`, wiring its exits:

```ts
feature: {
  delivery: {
    graphs: {
      backend: {
        steps: {
          implement: agent(implement(), { onPass: 'review' }),
          review: { segment: 'review', exits: { reviewed: 'ready-for-review' } },
          'ready-for-review': { segment: 'ready-for-review', exits: { ready: 'report' } },
          report: agent(report(), { onPass: 'DONE' }),
        },
      },
      frontend: {
        steps: {
          implement: agent(implement(), { onPass: 'review' }),
          review: { segment: 'review', exits: { reviewed: 'merge' } },
          merge: { segment: 'merge', exits: { merged: 'DONE' } },
        },
      },
    },
  },
},
```

Each call has its own steps (`review--code-review`) and failure budgets.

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
- The script reads `BERNARD_REQUEST`, and answers with the exit code and the `result.json` of the command it replaces: `0` passed, `1` with a `failureClass` (`conflict`, `uncommitted`, `ci-red`), `75` blocked ([steps and endings](../idr/steps-and-endings.md#what-bernard-merge-and-bernard-ready-for-review-do)).

</details>
