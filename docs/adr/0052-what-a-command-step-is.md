# What a command step is

Accepted · 2026-11-17

## Context

Some steps of a ticket's graph need no model: running the linter, drafting a pull request's description from the commits, waiting for a build. As skills they cost a harness session, tokens and a result the model may get wrong, and a flaky one cannot be told from a failing check. The team wants a deterministic step, in the graph, routed and recorded like any other, in the ticket's working copy and under its write scope (ADR-0014).

## Criteria

1. **Deterministic and cheap**: no harness session, no model, a result that follows from what ran.
2. **Same flow as a skill's step**: routed by `onPass`, `onFail`, `onExhausted` and `maxFailures`, recorded in the same record, on both runners (ADR-0004, ADR-0030), under the same write scope.
3. **Written in what the team already knows**: a project's own scripts and tools, with no SDK to learn.
4. **Bounded**: a command that hangs or leaves children behind never stalls a run.
5. **One place to check**: the config load rejects a step that cannot run.

## Options

- **A JavaScript function in the config.** Typed, but runs in the orchestrator's process, not in the ticket's working copy or workspace, so fails 2 on Coder; and every project needs Node tooling for a one-line command (3).
- **A shell command, or a script of `.factory/scripts/`, run through the runner's shell.** Runs where the skills run, on both runners, with the same write scope check. Meets 1 to 5, at the cost of an exit-code contract.
- **A skill that runs the command.** Meets 2 and 3, fails 1: a session, tokens and a model that may skip or misreport the command.

## Comparison

| Option | 1. Deterministic | 2. Same flow | 3. Known tools | 4. Bounded | 5. Checked at load |
| --- | --- | --- | --- | --- | --- |
| JavaScript function | 🟢 | 🔴 | 🔴 | 🟠 | 🟢 |
| Shell command or script | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 |
| Skill that runs it | 🔴 | 🟢 | 🟢 | 🟠 | 🟠 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A shell command, or a script of the project, run through the runner's shell: the only option that is deterministic and runs where the skills run.

- **The same step as a skill's, without the model.** It takes the same routes and budget, and runs under the same write scope. It takes no skill and no model.
- **It reads its request from a file**, and gets a folder for its handoff. The request never enters the committed record.
- **Its exit code is its result**: passed, blocked or failed. A command that could not start, was killed or ran out of time is a crash, retried then parked as a harness crash is.
- **It may add to its result** a failure class, a handoff and an error, in a file whose shape is strict: a malformed one is a crash, never a guess. The handoff is any object, with no schema.
- **Its output is its log**, live.
- **It is bounded**: every command has a timeout, which kills its children too.
- **The config load refuses a script that cannot run.**

## Consequences

- A project's tools and scripts become steps with nothing to learn but the exit codes.
- A script is the project's code: it runs with the runner's environment, so the secrets the runner passes reach it, and its output is redacted before the record is committed (ADR-0042).
- A command cannot ask a question: it has no open questions.
