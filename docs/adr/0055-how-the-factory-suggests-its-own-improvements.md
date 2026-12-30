# How the factory suggests its own improvements

Accepted · 2026-11-17

This amends ADR-0043 and ADR-0045.

## Context

Every run leaves its records in the repo: the failure classes, the attempts, the crashes, the steps that ran out of failures and the feedback of each reviewer (ADR-0020). Nobody reads them together, so a cause that costs the same attempts in every feature, such as a skill that keeps writing outside its scope, stays in the overlay until a human notices it. The factory should read its own records and propose the smallest change to the overlay that removes each major cause, as a pull request the team reviews like code.

## Criteria

1. **Reviewed like code**: every change lands as a pull request, and a human merges it. Nothing outward-facing is published by a headless step (ADR-0052).
2. **Deterministic input, cheap**: what the model reads is computed by code and costs no session, and the set of features it analyses is fixed once.
3. **No new engine**: it runs on the pipeline, the steps, the segments and the pull-request step as they are (ADR-0015, ADR-0043).
4. **Callable both ways**: a project can end its own ticket graph with it, or run it alone on a schedule.
5. **Nothing analysed twice**: a feature's records are read once, and the file that says so is in git.

## Options

- **A skill that reads the records itself.** Meets 3 and 4, fails 2: the model re-reads dozens of record files, with no bound on what it reads, and which features it analysed depends on its session (5).
- **A service outside the pipeline** (a cron job or a dashboard that files issues). Meets 2. Fails 3 and 1: a second runner with its own credentials, and a bot that writes to the repo or the tracker.
- **A core segment `digest` → `optimise` → `pull-request`, and a named pipeline that runs it.** `digest` is a command step (ADR-0052), `bernard optimise digest`, that replays the records of the features merged and not yet analysed into one bounded digest; `optimise` is a core skill that ranks the causes and changes `.factory/`; `pull-request` is the core step. The segment is global like any (ADR-0043), the pipeline named `optimise` (ADR-0045). Meets 1 to 5, at the cost of a core that ships a segment and a pipeline, and of a `tickets` command in place of the skill, since a feature of this pipeline has nothing to split.

## Comparison

| Option | 1. Reviewed | 2. Deterministic input | 3. No new engine | 4. Callable both ways | 5. Once |
| --- | --- | --- | --- | --- | --- |
| A skill that reads the records | 🟢 | 🔴 | 🟢 | 🟢 | 🔴 |
| A service outside the pipeline | 🔴 | 🟢 | 🔴 | 🟠 | 🟠 |
| A core segment and pipeline | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A core segment and pipeline: it alone meets the five criteria.

The core ships the `optimise` segment and the `optimise` pipeline. A project may call the segment from its own graph or run the pipeline as it is, and declares neither: it adapts their prompts, not their structure.

A command computes a bounded digest of the records, so the model starts from a bounded input and the list of analysed features is code's. An agent step makes the smallest changes to the overlay for the causes that cost the most, a relative share and not a fixed threshold, so the rule holds for a project with few runs as for one with many. It records what it found in git, beside each analysed feature, in the same pull request as the changes: a pull request left unmerged leaves the features to analyse again. A cause only an engine change fixes is drafted for a human to file.

Out of this decision: several passes in one run, merging the pull request without a human, and closing issues from the digest.

## Consequences

- The records become input: what they stop carrying is what the digest stops counting. What they carry to profile a step is numbers and names only (ADR-0042).
- What a past run recorded is input too: the next runs read it to leave features out and to follow up the causes acted on.
- A feature of this pipeline has nothing to split, so its ticket is written by a command and not by a skill.
- The core ships a segment and a pipeline that a project cannot replace.
- Nobody files the engine issues but a human, from the pull request.
