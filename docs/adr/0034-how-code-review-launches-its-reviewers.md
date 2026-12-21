# How code review launches its reviewers

Accepted · 2026-10-29

## Context

`code-review` ran one reviewer per dimension, five in all, and relaunched each one up to three times: when it found a `blocking` or `major` finding, when it covered less than the bundle, and when it wrote no valid report. A ticket's graph already re-reviews the code: `code-review` sends its findings to `apply-review`, which sends the fixed code back to `code-review` (ADR-0015). The relaunches inside the step repeated that loop, for up to 15 launches per review.

## Criteria

1. **One re-review loop**: a ticket's graph already re-reviews the code (ADR-0015), and relaunches inside the step repeated that loop.
2. **Few launches**: relaunching each reviewer cost up to 15 launches per review.
3. **Simple over complex**: a lost reviewer already shows in the handoff and the recap.

## Options

- **Keep a reviewer per dimension, relaunched until it finds nothing new.** It repeats the graph's loop inside the step (1), and costs up to 15 launches (2).
- **Three reviewers, each launched once.** They are launched in one message (2), and the re-review is the graph's `code-review ⇄ apply-review` loop (1). A lost reviewer is not retried: it is handed off with what it reviewed (3).
- **Relaunch only a lost reviewer.** Simple over complex (3). A lost reviewer already shows in the handoff and the recap.

## Comparison

| Option | 1. One loop | 2. Few launches | 3. Simple |
| --- | --- | --- | --- |
| A reviewer per dimension, relaunched | 🔴 | 🔴 | ⚪ |
| Three reviewers, once each | 🟢 | 🟢 | 🟢 |
| Relaunch only a lost reviewer | 🟢 | 🟠 | 🔴 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

Three reviewers, each launched once. `code-review` now runs three reviewers, each launched once, in one message:

- `review-quality`: the shape, the letter of the code style and the names, which are one question, does the code look like the codebase it lives in, at three altitudes. It merges the architecture and naming reviewers.
- `review-security-bugs`: will the change leak, misbehave or be slow. It merges the security reviewer and the bug and performance reviewer.
- `review-tests`: whether the tests are worth anything.

Each merged reviewer keeps every criterion of the two it replaces, in subsections of one criteria slot. The re-review is the graph's `code-review ⇄ apply-review` loop, bounded by the step's failure budget. Relaunching only a lost reviewer is left out for now.

## Consequences

- A reviewer that writes no valid report, or covers less than the bundle, is handed off with what it reviewed, `0` when it was lost, and the review is not called clean. It is not retried, and the step still passes unless a `blocking` or `major` finding was kept, even when the lost reviewer is `review-security-bugs`: a pass can reach the pull request with no security review. The pull request's description names each such reviewer as a gap in the review, so the people who review it know which dimension they review alone.
- The code-review handoff lists the three reviewers, each once, a lost one included: its schema rejects a handoff that leaves one out.
- The reviewer reports and the code-review handoff count no relaunches.
- The criteria slots are `review.quality.criteria`, `review.security-bugs.criteria` and `review.tests.criteria`. A project that overrode an old slot moves its criteria into the new one.
