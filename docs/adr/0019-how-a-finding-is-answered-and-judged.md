# How a finding is answered and judged

Accepted · 2026-10-19

## Context

Two controllers send a ticket back: `validate` to `implement`, `code-review` to `apply-review` (ADR-0015). Until now the fixing step fixed what it agreed with and said the rest in prose. Nothing recorded which finding it had dropped, or why, and a controller could not tell a finding answered from a finding ignored.

## Criteria

1. **Every finding answered**: nothing recorded which finding the fixing step had dropped, or why, and a controller could not tell a finding answered from a finding ignored.
2. **Controllers judge cold**: a controller that sees the earlier verdicts is biased.
3. **The ticket keeps moving**: an open question for every contest would stop the ticket at every disagreement.
4. **Explicit and true**: finding the failed handoff by convention is implicit, and wrong after a `BLOCK` and a `retry`; calling nits contested is not true.
5. **Each concern with its owner**: `implement` already owns the ticket's code and its tests, `feedback` is what a human asked at a gate, and whether two findings are the same defect is a rule a schema cannot tell, which lives in the skills.

## Options

- **A separate `apply-validation` step after `validate`.** `implement` already owns the ticket's code and its tests; validation failures go back to it (5).
- **A verdict for every finding, a contest settled by rediscovery.** The fixing step writes one verdict per finding it received, in its handoff (1). `validate` and `code-review` read the code, the ticket and the project's context, never an earlier verdict or contest (2). A contest nobody finds again stands, and the pull request lists it for the human review (3). A request sent back by a failure carries `failure.handoffDir`, so the fixing step reads its findings without guessing, and `deferred` covers a `minor` or `nit` review finding (4). The step judges whether two findings are the same defect (5).
- **Validation findings in the request's `feedback`.** `feedback` is what a human asked at a gate, with its own clearing rules (5).
- **Find the failed handoff by convention, the most recent `<step>-<n>/`.** Implicit, and wrong after a `BLOCK` and a `retry` (4).
- **A `previous` field on every request.** It served only to show verdicts to controllers, who judge cold (2).
- **Controllers settle contests.** They receive the contested findings and drop or rebut them. A controller that sees the earlier verdicts is biased (2). It would also need finding ids stable across reviews and a `rebuttal` field.
- **Every contest becomes an open question.** It would stop the ticket at every disagreement (3).
- **A `recontested` flag in the handoff.** A schema cannot tell that two findings are the same defect; the rule lives in the skills (5).
- **No `deferred`.** The step would have to fix every nit, or call nits contested, which is not true (4).

## Comparison

| Option | 1. Every finding answered | 2. Judge cold | 3. Ticket moves | 4. Explicit and true | 5. Concern with its owner |
| --- | --- | --- | --- | --- | --- |
| A separate `apply-validation` step | ⚪ | ⚪ | ⚪ | ⚪ | 🔴 |
| A verdict per finding, rediscovery | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 |
| Findings in `feedback` | ⚪ | ⚪ | ⚪ | ⚪ | 🔴 |
| Failed handoff by convention | ⚪ | ⚪ | ⚪ | 🔴 | ⚪ |
| A `previous` field | ⚪ | 🔴 | ⚪ | ⚪ | ⚪ |
| Controllers settle contests | ⚪ | 🔴 | ⚪ | ⚪ | ⚪ |
| Every contest an open question | ⚪ | ⚪ | 🔴 | ⚪ | ⚪ |
| A `recontested` flag | ⚪ | ⚪ | ⚪ | ⚪ | 🔴 |
| No `deferred` | ⚪ | ⚪ | ⚪ | 🔴 | ⚪ |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A verdict for every finding, a contest settled by rediscovery.

- **A verdict for every finding.** The fixing step writes one verdict per finding it received, in its handoff: `fixed`; `contested`, with a required proof, a located citation (`path § section` of the ticket, the plan, an ADR, a standard) or a concrete scenario; `deferred`, for a `minor` or `nit` review finding only; `questioned`, when the step raised an open question instead (below). A verdict cites its finding by position in the handoff it answers, and that handoff's path is in the fixing step's handoff.
- **Pass condition.** `implement` passes when every validation finding has a verdict, every acceptance criterion has a test and the checks are green. `apply-review` passes when every `blocking` and `major` finding is `fixed`, `contested` or `questioned`, and the checks are green.
- **Controllers judge cold.** `validate` and `code-review` read the code, the ticket and the project's context, never an earlier verdict or contest.
- **A contest is settled by rediscovery.** The fixing step reads its own previous handoff. When an independent controller finds again a defect the step contested (same place, same problem), the contest is rejected: the step fixes it or raises an open question, and may not contest it twice. The step judges whether two findings are the same defect. A contest nobody finds again stands, and the pull request lists it for the human review.
- **The failed handoff is named.** A request sent back by a failure carries `failure.handoffDir`, the failed attempt's handoff directory in the ticket's record (ADR-0012, ADR-0017), so the fixing step reads its findings without guessing.

## Consequences

- A step can only drop a blocking or major finding by proving the code right, and an independent controller rediscovering the defect overrides it.
- The contests that stand reach the human review through the pull request's description.
- The handoffs' schemas carry the rules one handoff can prove (ADR-0025): verdicts are a union on `verdict`, so a `contested` one requires its `proof` and a `questioned` one its `question`, and in `apply-review` a `deferred` verdict copies a `minor` or `nit` severity. The rules that span handoffs stay in the skills: one verdict per finding of `findingsFrom`, a contest made only once, and whether `passed` is deserved.
