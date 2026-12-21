# How a docs and demo ticket is reviewed

Proposed · 2026-12-21

## Context

Most features end on a ticket that only updates the docs and the demo, and it went through the same graph as code. Across 27 such tickets, the code review took 61% of the cost, yet only 1 of its 28 major or blocking findings was in Markdown, and 18 were in the demo. Some demos passed without being run, in four features, and the full checks ran in three separate sessions. What a docs ticket needs checked is whether its demos run and fail when their claim is false, and whether its text is true to the code.

## Criteria

1. **A demo is run, or said not to be**: a demo that passes unrun hides a broken feature from the team.
2. **Cost**: the review of a docs ticket should not pay for three code reviewers and three runs of the checks.
3. **The text stays true to the code**: a stale or wrong mention is the defect a docs ticket exists to prevent.
4. **No new mechanism**: the factory's parallel steps (ADR-0066) and command steps (ADR-0052) should be enough.

## Options

- **Keep the ticket graph for every ticket.** No new graph (4), and the review reads the text (3), but it costs the most (2), and nothing runs the demos (1).
- **A graph of its own, reviewed by one session that runs the checks and the demos and judges the text.** Cheaper (2) and reads the text (3), but a session can still report a demo run that it never ran, or stop at the first red one (1).
- **A graph of its own, reviewed at once by a script and a read-only session.** The script runs the checks and every demo the writer declares, records each result, and leaves a demo whose environment is missing not run with its reason, which the feature's pull request lists (1). The session proofreads the text and the demos' claims and runs nothing (3). One writer answers both, and the graph is a parallel step of a command step and a skill step (4). The checks run once (2).

## Comparison

| Option | 1. Demos run | 2. Cost | 3. True text | 4. No new mechanism |
| --- | --- | --- | --- | --- |
| The ticket graph for every ticket | 🔴 | 🔴 | 🟢 | 🟢 |
| One session reviews | 🟠 | 🟢 | 🟢 | 🟢 |
| A script and a read-only session at once | 🟢 | 🟢 | 🟢 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A script and a read-only session at once, in a graph of this repo's overlay that a ticket changing only docs and the demo goes through. A ticket that also changes other source keeps the ticket graph.

- A failure of either lane goes back to the writer, which answers each finding of each failed lane. A ticket whose review runs out of tries blocks: it never merges unreviewed.
- A demo script fails by itself when its claim is false, and has no test of its own. The environment a demo needs is a closed list, so a typo is refused rather than read as a missing environment.
- A demo left not run does not block the ticket. The feature's pull request names it, with its reason, through a slot of the core skill that drafts that description, where a project adds its own paragraphs.

## Consequences

- The graph ships in this repo's overlay, not in the core: a project copies it if it wants it.
- The slot is core: any project can add paragraphs to its feature's pull request, as the demo app does with its migrations.
- The contributing guide states the rule on demo scripts, and a demo script shows the graph and the slot.
- It builds on ADR-0066 and ADR-0052, and reverses no decision.
