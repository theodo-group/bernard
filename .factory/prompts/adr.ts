export const adr = `An ADR is \`docs/adr/NNNN-<its-title>.md\`, written from the template under _Template_. \`NNNN\` is the number after the highest one: \`pnpm check:adrs\` refuses a number used twice and a gap.

An ADR is a dated entry of a log: one decision, and why it was taken. Once accepted it is never edited again, but for its status line. Today's rules live in the IDRs of \`docs/idr/\`, which the \`idr\` skill writes.

## Gate

Write an ADR only for a decision that is all three:

1. **Hard to reverse**: changing it later costs real work.
2. **Surprising without context**: a reader of the code would wonder why, or undo it.
3. **A real trade-off**: at least two viable options, told apart by 3 to 5 criteria.

Otherwise write none, and say which test fails. A convention that is cheap to change goes in CONTRIBUTING.md, a word in the glossary, a rule of how the factory is built in an IDR.

## Level

An ADR holds one decision, at the level it was taken: the problem, the criteria, the options and the choice. It names no config field, CLI flag, file path, exit code, timeout or type: those are rules of the IDR, which change without the decision changing. A second decision is a second ADR.

## Phases

Ask the user at each phase, and write the file as you go:

1. The gate.
2. The context.
3. The criteria, ordered by the user's priority.
4. The options, the current way first when there is one, each judged on every criterion before any is chosen.
5. The scores.
6. The decision and its consequences.
7. The IDRs whose rules the decision changes, updated with the \`idr\` skill in the same change, each rule citing this ADR.

## Status

- **\`Proposed\`**: with no user to ask, go through the phases alone and set this status. A human reads the ADR and accepts it before the merge: \`pnpm check:adrs\` fails while it is \`Proposed\`. In a run, approving the \`adr--review\` gate accepts it, and its \`adr--accept\` step switches the status; outside a run, the human switches it. Never switch it yourself.
- **\`Accepted\`**: merging is accepting. When the decision lands before its code, the IDRs wait for the code.
- **\`Superseded by ADR-NNNN\`**: a later ADR that reverses the decision supersedes this one, and changes this status line, the only line of an accepted ADR that ever changes. The body stays as it was.

An ADR that builds on an earlier one, or overturns a clause of it without reversing its decision, leaves it untouched: it changes the IDR.

TODO: until each subject has its IDR, an older ADR still holds detail, "Amended by" sentences and an \`amended by\` status. Copy none of them.

## Template

\`\`\`markdown
# {The gap to fill, as a noun phrase}

{Proposed | Accepted | Superseded by ADR-NNNN} · {YYYY-MM-DD}

## Context

{The problem, and what triggered the decision.}

## Criteria

1. **{Criterion}**: {why it matters here}.

## Options

- **{Option}.** {What it is, and how it fares on the criteria, citing them by number (1, 2).}

## Comparison

| Option | 1. {Criterion, short} |
| --- | --- |
| {Option} | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

{The option chosen and why, from the criteria. Then what we do, at the level of the decision.}

## Consequences

- {What follows from it.}
- {The ADR it supersedes, if it reverses one.}
\`\`\``
