# How upstream is written

Accepted · 2026-12-04

## Context

`upstream` is a list, and the delivery is a graph, and the two describe a step with different words. An upstream step declares a `mode` (`auto`, `generate` or `interactive`) and a gate `policy`; a delivery step declares `onPass`, `onFail`, `onExhausted` and `maxFailures`. Nothing routes an upstream step on a failure, and nothing gates a delivery step by `mode`. A reader of `@theodo/bernard/config` learns the shape of a step twice.

`generate` hides the most: one word declares an autonomous step, a gate where a human reviews its document, and the way back when the human requests changes. The config shows one step where the feature goes through two.

The seam shows as soon as a step kind spans both. A command step in `upstream` (ADR-0052) had to drop `mode`, which means nothing for `pnpm audit`, so `upstream` holds two shapes. The `tickets` step was declared twice, implicitly after the last upstream step and explicitly as the last item of the list (ADR-0065). ADR-0028 kept upstream a list for a later redesign, and ADR-0052 and ADR-0066 each deferred their part of it to this redesign.

## Criteria

1. **One vocabulary**: a step is declared with the same fields upstream and in the delivery, so a reader learns them once.
2. **Explicit over implicit**: a review is a step of the graph the config shows, not a `mode` that adds one; the `tickets` step is declared, not implied.
3. **Failures route alike**: an upstream step fails, retries and parks as a delivery step does.
4. **The way to one graph**: the shape leads to upstream and delivery as one graph, which a later loop step and switch step build.
5. **A small contract**: few kinds of step and of field, and a config check that names the step at fault.

## Options

- **The list, as today.** `mode` stays, with its built-in approval and its own failure handling. Upstream keeps two shapes, a skill's and a command's (1), the approval is implied by `generate` (2), a failed step waits in `failed` with no route (3), and nothing leads to one graph (4). The contract is the smallest it already is (5).
- **A graph, written like a delivery graph.** `upstream` is `{ start, steps, maxFailures }`, its steps the delivery's kinds, with gates as explicit steps. The reader learns one vocabulary (1), a review is a step (2), failures route as in delivery (3), and the delivery's node builders and checks apply (4, 5). It adds two things to the contract, the `interactive` run step and the `DELIVER` terminal.
- **Upstream as a segment of the delivery graph.** The upstream steps become a segment called by the ticket graphs. Segments hold no `tickets` step and no human wait that outlives a ticket, and upstream runs once per feature, not once per ticket: it fits none of what a segment is (4, 5).

## Comparison

| Option | 1. One vocabulary | 2. Explicit | 3. Failures route alike | 4. Way to one graph | 5. Small contract |
| --- | --- | --- | --- | --- | --- |
| The list, as today | 🔴 | 🔴 | 🔴 | 🔴 | 🟠 |
| A graph like a delivery graph | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 |
| Upstream as a segment | 🟢 | 🟢 | 🟢 | 🔴 | 🔴 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A graph, written like a delivery graph: the only option with no 🔴.

- **`mode` goes.** What it hid is declared: an autonomous step is a step like any other, and the review of its document is a gate of its own after it.
- **An interactive step is the one kind only upstream has.** It has no approval of its own: a review after it is a gate the config shows.
- **The `tickets` step is declared**, and the only one that hands the feature over to its delivery.
- **Failures route as in a delivery graph**: a step out of budget leaves by its route, or waits for a human.
- **Step ids are one namespace across upstream and delivery.**

## Consequences

- A project that declared `mode` writes the gate it meant.
- The step kinds, the checks and the drawings of the delivery serve upstream: a command step and a parallel step run there too (ADR-0052, ADR-0066).
- Handing over to the delivery is a stepping stone: a later decision replaces it with a loop step and a switch step, so that upstream and delivery become one graph.
