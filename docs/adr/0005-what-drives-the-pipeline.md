# What drives the pipeline

Accepted · 2026-10-05

## Context

Both existing factories moved their loops out of agent conversations after measuring the cost: in one of them, a single orchestrating agent ran 152 turns and 43.7M tokens. Pi has no equivalent of Claude Code's Workflow scripts, so the orchestrator can't be one either.

## Criteria

1. **Cost**: in one existing factory, a single orchestrating agent ran 152 turns and 43.7M tokens.
2. **Runs on Pi**: Pi has no equivalent of Claude Code's Workflow scripts.

## Options

- **An external orchestrator process.** It takes the loops out of agent conversations, as both existing factories did after measuring the cost (1). A state machine in TypeScript, it launches each step as a top-level harness session through one driver per harness (2).

## Comparison

| Option | 1. Cost | 2. Runs on Pi |
| --- | --- | --- |
| An external orchestrator process | 🟢 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

An external orchestrator process. A state machine, written in TypeScript and versioned with the core, runs a declarative pipeline definition. It launches each step as a top-level harness session (`claude -p`, `pi --mode json`) through one driver per harness. Skills implement steps; they don't chain to each other.

## Consequences

- Every step can still be run by hand.
- An overlay can add, replace or remove steps in the pipeline definition.
- The orchestrator's owner decides the engine, the format of the pipeline definition, and the retry and resume semantics.
