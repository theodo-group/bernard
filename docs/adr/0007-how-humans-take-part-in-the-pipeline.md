# How humans take part in the pipeline

Accepted · 2026-10-05

## Context

Pi has no UI in headless mode, and in-skill questions are what one existing factory had to override with a dedicated rules prompt for its autonomous runs.

## Criteria

1. **Headless on Pi**: Pi has no UI in headless mode.
2. **No override prompt**: one existing factory had to override in-skill questions with a dedicated rules prompt for its autonomous runs.

## Options

- **Gates as orchestrator states, reviews in pull requests.** Skills never ask a human anything during an autonomous run (1, 2): a gate is a pipeline state the orchestrator pauses on, and reviews happen in pull requests.

## Comparison

| Option | 1. Headless on Pi | 2. No override prompt |
| --- | --- | --- |
| Gates as orchestrator states, reviews in PRs | 🟢 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

Gates as orchestrator states, reviews in pull requests. A session of an autonomous step never asks a human anything.

- **A gate is a pipeline state the orchestrator pauses on**, and a human's answer is an event it receives.
- **A conversational step is an interactive step**, which a human runs in their own harness. The orchestrator waits for its outcome.
- **Each gate's policy is a project's setting**: wait for a human, or decide and log it.

What an autonomous step does with a choice it cannot settle is ADR-0081.

## Consequences

- The project decides where a human is planned in, by the gates and the interactive steps it writes in its graphs. A run also waits for one when it cannot go on alone.
- The reviewer works in the pull request, on the forge. The answer to the gate is a separate gesture.
