# How a ticket ends

Accepted, amended by ADR-0066 · 2026-11-18

## Context

A ticket graph ends on the `DONE` keyword (ADR-0015), and whether the ticket lands is inferred from the graph's shape: a graph with a `pull-request` step and no gate after it merges itself (`mergesItself` in `packages/contracts/src/pipeline.ts`, ADR-0041). The landing is split in two. Inside the step, `bernard pull-request` fast-forwards the ticket's code onto its merge target, the feature's branch or the base branch under `per-ticket` (ADR-0051), then waits for the feature pull request's checks. At `DONE`, the runner lands the ticket's record commit the same way. That second landing is not a step: the viewer does not draw it, it has no attempt, no `onFail` and no budget, and when it fails the run stops.

A feature's ending is not drawn either: its pull request is opened and kept by its tickets' `pull-request` steps (ADR-0041), and no graph says how the feature reaches the base branch.

The forge-landing issue turns `pull-request` into a segment whose command step reports `landed`. The decision moves from the graph's shape to run time, which the config load cannot check, so the run needs three guards: only a command step may report it, landing ends the ticket, and a gate decides nothing.

The team asks whether the end of a ticket should be a step the graph shows, the viewer draws with its attempts, and the config load checks.

## Criteria

1. **The end is visible**: how a ticket ends is a step the graph shows and the viewer draws, with its attempts, routes and budget.
2. **A failure routes**: a red CI or a failed landing goes to a step instead of stopping the run, and a retry or a replay is safe to run twice.
3. **Known before the run**: the config load knows how each graph ends, so no run-time guard is needed.
4. **Simple config**: a common graph writes nothing it does not mean, such as a step that does nothing.
5. **The merge stays the team's unless the graph says otherwise** (ADR-0015, ADR-0041): nothing reaches a branch without a human, unless the graph asks for it.

## Options

- **Today: `DONE`, and `mergesItself` infers the landing.** No gate after `pull-request` means the ticket merges itself. The code lands inside the `pull-request` step, which routes a red CI, but the record lands at `DONE` with no step, attempt or route, and a failure there stops the run (1 🔴, 2 🟠). The shape is known at load (3) and graphs write nothing extra (4). A gate keeps the ticket's pull request for the team (5).

  ```ts
  // Bernard merges the ticket: no gate after pull-request
  'pull-request': { onPass: 'DONE' },

  // The team merges the ticket's pull request
  'pull-request': { onPass: 'human-review' },
  'human-review': { gate: true, onPass: 'DONE' },
  ```
- **The forge-landing issue: `DONE`, and a command step reports `landed`.** `pull-request` becomes a segment whose `land` step runs `bernard pull-request --merge`. The step is drawn, but which step lands is known only once it reports, and the record still lands at `DONE` (1 🟠). `ci-red` routes to `ci-fix`, and the record landing still stops the run (2 🟠). The decision is made at run time, behind three guards (3 🔴). The `--merge` flag is all a graph writes (4), and a gate decides nothing, which keeps the team's merge (5).

  ```ts
  // Bernard merges the ticket: the project overrides the core segment with --merge
  segments: {
    'pull-request': {
      start: 'describe',
      exits: ['landed'],
      steps: {
        describe: { onPass: 'land' },
        land: {
          command: 'bernard pull-request --merge',
          onPass: 'landed',
          onFail: { conflict: 'describe', uncommitted: 'describe', 'ci-red': 'ci-fix' },
        },
        'ci-fix': { onPass: 'land' },
      },
    },
  },
  // in the ticket graph
  'pull-request': { segment: 'pull-request', exits: { landed: 'DONE' } },

  // The team merges: the core segment, without --merge, then a gate
  'pull-request': { segment: 'pull-request', exits: { landed: 'human-review' } },
  'human-review': { gate: true, onPass: 'DONE' },
  ```
- **The last step says how the ticket ends.** The step `DONE` follows runs one of three core endings: `merge` lands the ticket, `ready-for-review` hands the ticket's pull request to the team, `report` lands no code. An overlay may override them, not rename them, and the config load refuses a graph that ends on anything else (3). `mergesItself` goes: today's merge mode becomes `… → validate → merge → DONE`. The landing is a drawn step (1), `merge` waits for green CI on the ticket's branch before it lands and routes its failures, and an already merged ticket passes, so it is safe to run twice (2). A graph with no code to land ends on `report`, a step that only says so (4 🟠). Bernard merging after a human is opt-in, `… → ready-for-review → human-review (gate) → merge → DONE` (5).

  ```ts
  // Bernard merges the ticket
  validate: { onPass: 'merge', onFail: 'implement' },
  merge: { segment: 'merge', exits: { merged: 'DONE' } },

  // The team merges the ticket's pull request
  'code-review': { onPass: 'ready-for-review', onFail: 'apply-review' },
  'ready-for-review': { segment: 'ready-for-review', exits: { ready: 'DONE' } },

  // Bernard merges once a human approved
  'ready-for-review': { segment: 'ready-for-review', exits: { ready: 'human-review' } },
  'human-review': { gate: true, onPass: 'merge', onChanges: 'apply-review' },
  merge: { segment: 'merge', exits: { merged: 'DONE' } },

  // No code to land, such as a spike
  analyse: { onPass: 'report' },
  report: { onPass: 'DONE' },
  ```
- **A mandatory `close` step that always lands.** Every graph ends on `close`, the only step that may land. In gate mode Bernard merges the ticket's pull request once the gate is approved. Visible (1), routed (2) and checked at load (3) as the option above, and the `landed` report, its guards and the stacking on unmerged branches (`stackedTooMuch`, `unmerged`, retargeting) go away. A graph with nothing to land writes a `close` that does nothing (4 🟠). A gate no longer hands the merge to the team, and a `decide-and-log` gate under `per-ticket` merges into the base branch with no human (5 🔴). Overturns ADR-0041.

  ```ts
  // Bernard merges the ticket
  validate: { onPass: 'close', onFail: 'implement' },
  close: { onPass: 'DONE', onFail: 'implement' },

  // A gate: Bernard merges once it is approved, the team no longer merges
  'pull-request': { onPass: 'human-review' },
  'human-review': { gate: true, onPass: 'close' },
  close: { onPass: 'DONE' },

  // Nothing to land: close does nothing
  analyse: { onPass: 'close' },
  close: { onPass: 'DONE' },
  ```
- **A `close` step that lands in merge mode only.** The land step renamed: visible (1) and routed (2), but in gate mode it does nothing, so whether it landed is still reported at run time, with the forge-landing issue's guards (3 🔴), and every gated graph writes a `close` that does nothing (4 🟠). Keeps the team's merge (5).

  ```ts
  // Bernard merges the ticket: close lands
  validate: { onPass: 'close', onFail: 'implement' },
  close: { onPass: 'DONE', onFail: 'implement' },

  // The team merges: close does nothing, and reports at run time that it landed nothing
  'pull-request': { onPass: 'human-review' },
  'human-review': { gate: true, onPass: 'close' },
  close: { onPass: 'DONE' },
  ```

## Comparison

| Option | 1. Visible | 2. Failure routes | 3. Known before the run | 4. Simple config | 5. Team's merge |
| --- | --- | --- | --- | --- | --- |
| Today: `DONE` and `mergesItself` | 🔴 | 🟠 | 🟢 | 🟢 | 🟢 |
| The forge-landing issue: a reported `landed` | 🟠 | 🟠 | 🔴 | 🟢 | 🟢 |
| The last step | 🟢 | 🟢 | 🟢 | 🟠 | 🟢 |
| A `close` that always lands | 🟢 | 🟢 | 🟢 | 🟠 | 🔴 |
| A `close` in merge mode only | 🟢 | 🟢 | 🔴 | 🟠 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

The last step says how the ticket ends. It is the only option with no 🔴: the landing is a drawn step that routes its failures and is known at load (1, 2, 3), and the team keeps the merge unless the graph ends on `merge` (5). Its cost is a `report` step in graphs with no code to land (4). Coupled with a feature's downstream, the same three endings say how a feature ends.

- **The ending.** The elements an edge to `DONE` leaves from are each a call to a core segment, `merge` or `ready-for-review`, or a step that runs the core skill `report`, and all name the same one. `DONE` follows the ending directly: the config load refuses a graph where it follows anything else, a gate included. An overlay overrides them (ADR-0010), never renames them. `DONE` stays, as the keyword that follows the ending.
- **`merge`**, a core segment in the forge-landing issue's shape, lands the branch on its merge target: a ticket's on the feature's branch, or on the base branch under `per-ticket` (ADR-0051), and a feature's on the base branch. It waits for green checks on the branch before it lands, a red CI or a conflict routes to a fix step inside the segment, and a branch already merged passes, so a retry or a replay runs it twice safely.
- **`ready-for-review`**, a core segment, is `pull-request` renamed. It opens the pull request when none exists, then makes it ready for review: green checks, no conflicts, the description up to date, out of draft. It is the only writer of the description. The ticket is done once its pull request is ready, and the team merges it on the forge (ADR-0041's gate mode).
- **`report`**, a barebone core skill, ends a graph that lands no code, such as an analysis, a spike or a monitoring graph. It touches no branch: what the steps before it pushed stays on the remote, unmerged. A project overrides it to reach outside the repo, such as a message on Slack or a page on Notion.
- **Merging after a human is explicit**: `… → ready-for-review → human-review (gate) → merge → DONE`. Under `per-ticket` with a `decide-and-log` gate, it merges into the base branch with no human, as the graph wrote.
- **A feature's downstream.** A pipeline's `downstream` is a graph, with a `start` and routed steps like a ticket graph, that runs on the feature's branch once every ticket is `DONE`, and ends on one of the same three: `ready-for-review` makes the feature pull request ready for the team, `merge` lands the feature on the base branch, `report` leaves the feature's branch on the remote. It names no branch: a feature always ends on the pipeline's base branch. Every pipeline has one, and the config load refuses a pipeline without it.
- **No pull request before an ending.** The core opens no draft: a pull request exists once a `ready-for-review` runs. A project that wants a draft earlier adds its own upstream step.
- **What goes.** `mergesItself`, `ticketMergesItself` and the request's `merge` field. The forge-landing issue's `landed` report, its `--merge` flag and its three guards: the orchestrator knows at load which tickets land. The core default graph's `human-review` gate.

## Consequences

- Amends ADR-0015: `DONE` follows one of three endings, and the "core `merge` step" it rejected is adopted, since the merge stays the team's unless the graph ends on `merge`.
- Amends ADR-0041: merge mode is a graph that ends on `merge`, gate mode one that ends on `ready-for-review`, and Bernard may merge after a gate when the graph says so. The feature pull request is made ready by the feature's downstream, no longer opened and kept by its tickets.
- Amends ADR-0051: a ticket lands on the base branch under `per-ticket` when its graph ends on `merge`.
- Amends ADR-0055: the `optimise` segment ends on `merge`, and the `optimise` pipeline's downstream on `ready-for-review`, so a human still merges its changes.
- The forge-landing issue is reworked: `merge` and `ready-for-review` are its segments, and neither reports at run time whether it landed.
- The records are not on the code's branches but in the records store (ADR-0063), so an ending lands code only, and a graph that ends on `report` loses no record.
- In merge mode a ticket has no pull request, so `merge` waits on checks a project's CI runs on a push to the ticket's branch.
- Stacking on unmerged branches (`stackedTooMuch`, `unmerged`, retargeting) stays for graphs that end on `ready-for-review`.
- A downstream `ready-for-review` may run while tickets' pull requests are still unmerged: a graph that wants its tickets merged first ends them on `merge`.
- The core's default ticket graph ends on `ready-for-review`, and its default downstream is `ready-for-review → DONE`. This repo's `.factory/` ticket graphs, which merge themselves today, end on `merge`.
- Steps take no parameters: a step that lands in another repo waits for the ADR on several repos.
- The command step of `ready-for-review` is named `publish`, as a step cannot share its exit's name. ADR-0036 holds the segments' content.
