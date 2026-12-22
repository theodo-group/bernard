# An upstream graph may end the feature

Proposed · 2026-12-22

## Context

ADR-0071 made upstream a graph whose terminals are `DELIVER` and `BLOCK`, refused `DONE` "for now", and required a `tickets` step in every upstream. Every pipeline therefore delivers tickets. Issue #30 (which cites the rule as ADR-0068's) asks for pipelines that deliver none: an audit, a scope check that finds nothing to do, a monitoring run. Today such a pipeline has to invent a `tickets` step that writes no ticket, then go through a delivery and a downstream that do nothing.

The delivery graphs already end without landing code: ADR-0056 gives them three endings, `merge`, `ready-for-review` and `report`, and `DONE` follows one of them directly.

## Criteria

1. **An analysis is declared as it runs**: a pipeline that delivers no ticket shows no `tickets` step, no delivery and no downstream it never runs.
2. **One vocabulary**: `DONE` and its endings mean upstream what they mean in a ticket graph (ADR-0071's criterion 1).
3. **A run cannot end by accident**: a graph that neither delivers nor ends is refused at load, as is a `DONE` that follows no ending.
4. **A small contract**: no new kind of step, terminal or pipeline.

## Options

- **Keep `DONE` refused.** An analysis writes a `tickets` step that hands over no ticket (1). Nothing is added (2, 4), and the run still ends, through an empty delivery (3).
- **`DONE` in an upstream graph, with its endings, and `tickets` only when the graph delivers.** A graph has a `tickets` step if and only if it reaches `DELIVER`, only `tickets` reaches it, and a graph without `tickets` must reach `DONE`. `DONE` follows `merge`, `ready-for-review` or `report`, checked as in a ticket graph. The analysis shows only its steps (1), `DONE` keeps its meaning (2), the rule refuses a graph that does neither (3), and no kind is added (4).
- **A pipeline kind of its own for analyses.** A pipeline declares itself analysis-only and has no delivery. It shows only its steps (1), but splits pipelines in two shapes (2, 4), and a scope check that finds nothing to do inside a delivering pipeline still cannot end the feature.

## Comparison

| Option | 1. Declared as it runs | 2. One vocabulary | 3. No accidental end | 4. Small contract |
| --- | --- | --- | --- | --- |
| Keep `DONE` refused | 🔴 | 🟢 | 🟢 | 🟢 |
| `DONE` upstream, `tickets` iff the graph delivers | 🟢 | 🟢 | 🟢 | 🟢 |
| An analysis pipeline kind | 🟢 | 🔴 | 🟢 | 🔴 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

`DONE` in an upstream graph, with its endings, and `tickets` only when the graph delivers: the only option with no 🔴.

```ts
upstream: {
  start: 'audit',
  steps: {
    audit: { onPass: 'audit-review' },
    'audit-review': { gate: true, onPass: 'report', onChanges: 'audit' },
    report: { onPass: 'DONE' },
  },
}
```

- **The terminals** of an upstream graph are `DELIVER`, `DONE` and `BLOCK`.
- **The `tickets` step** is there if and only if the graph reaches `DELIVER`, and is the only step that reaches it. A graph without it must reach `DONE`.
- **`DONE` follows an ending**, `merge`, `ready-for-review` or `report`, as in a ticket graph: a gate before `DONE`, or a step that is no ending, is refused.
- **`DONE` ends the feature**: no ticket is tracked or delivered, and the downstream does not run.

This amends ADR-0071, whose decision left `DONE` refused and the `tickets` step in every upstream.

## Consequences

- A graph that has a `tickets` step may also reach `DONE` elsewhere: a scope check with nothing to do ends the feature with no ticket.
- An ending upstream runs on the feature's branch: `merge` lands the feature, `ready-for-review` opens its pull request, and `report` leaves what it pushed unmerged.
- A pipeline without `tickets` keeps its default delivery and downstream, which it never runs: the drawings of the pipeline and the viewer leave the downstream out.
- A feature that ends with no ticket reads as done in its status, its tracker issue and the digest.
