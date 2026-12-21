# How a decision and today's rules are recorded

Accepted · 2026-12-16

## Context

An audit of the 77 ADRs found that a reader could not trust them. 33 held a clause that a later ADR had overturned, and four still read Accepted though a later one had reversed their decision. 15 of the 16 that read Proposed were built and merged. Six numbers named two files each.

An amendment added a name to the amended ADR's status line and a sentence beside the old one, which stayed. 26 ADRs were mostly config fields, flags, exit codes and file lists, so each feature had to amend several: one was amended ten times.

The review agent rates a violated ADR as a major finding, so a stale ADR gives a wrong verdict in a run. The guides already say what a project configures.

## Criteria

1. **True on reading**: what a human or a review agent reads as the rule is what the code does.
2. **The reasons survive**: the options that were compared, and why one won, can be read as they were weighed.
3. **Cheap to keep**: a change updates few documents, and none it can forget unnoticed.
4. **Written once**: a rule is not in a guide and again elsewhere.

## Options

- **ADRs amended in place, the amending ADRs listed on their status line (today).** A feature amends every ADR its rules appear in, and forgets some (3), so the old sentence stands beside the new one (1). A comparison still scores as failed an option that a later ADR adopted (2).
- **ADRs rewritten in place to the current decision, with no list.** True only while every change finds each ADR it touches, which the audit shows it does not (1, 3). Rewriting the options and the scores to fit today's choice erases what was weighed (2).
- **ADRs as a dated log, never edited, and nothing else.** The reasons stay as written (2) and nothing is kept up (3). Today's rule is the sum of the log, which each reader replays (1).
- **A dated log of ADRs, and an implementation decision record per subject for today's rules.** An IDR holds how the factory is built, rewritten in the change that alters it, and never what a project configures (1, 4). The ADRs stay as written (2). A decision touches two documents, but the second is the one code is reviewed against, so forgetting it shows (3).
- **The same, with the IDRs as the only source and the guides cut down to tutorials.** A rule is written once without a boundary to hold (4), but every guide is reworked (3), and a project's author reads internals to find a config field.

## Comparison

| Option | 1. True on reading | 2. Reasons survive | 3. Cheap to keep | 4. Written once |
| --- | --- | --- | --- | --- |
| Amended in place, with a list | 🔴 | 🟠 | 🔴 | 🟠 |
| Rewritten in place | 🟠 | 🔴 | 🔴 | 🟠 |
| A dated log alone | 🔴 | 🟢 | 🟢 | 🟢 |
| A dated log, and an IDR per subject | 🟢 | 🟢 | 🟠 | 🟢 |
| IDRs as the only source | 🟢 | 🟢 | 🔴 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A dated log of ADRs, and an implementation decision record per subject: it is the only option that keeps both the rule true and the reasons as they were weighed, at the cost of a second document that the review makes hard to forget.

- **An ADR** records one decision at the level it was taken, and is never edited once accepted, but for its status line.
- **A later ADR that reverses a decision supersedes it.** One that builds on it, or overturns a clause of it, leaves it untouched: an ADR is true as of its date.
- **An IDR** states the rules one subject of the factory follows today. It is rewritten in place by the change that alters a rule, and cites the ADRs for the reasons. Code is reviewed against the IDRs.
- **Merging is accepting.** An ADR written with no human to ask is Proposed, and does not merge until a human has read it and switched it.
- **A decision that fails the gate gets no ADR**: a convention that is cheap to change is a rule of an IDR or of the contributing guide.
- **A number names one ADR**, and the numbers run with no gap: a check refuses anything else.

## Consequences

- The existing ADRs are rewritten once, to state their decision as it stands, and their detail moves to the IDRs. From then on they are a log.
- A clause that a later ADR overturned is not marked on the older one: who wants today's rule reads the IDR.
- A change that alters a rule and takes no decision updates an IDR and writes no ADR.
- A decision can be accepted before it is built: its status names the ticket that builds it, and the IDR waits for the code.
- Two changes in flight can take the same number: the check then fails on the main branch until the newer one is renumbered.
