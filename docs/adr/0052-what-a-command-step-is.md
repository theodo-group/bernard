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

A shell command, or a script, run through the runner's shell, with this contract.

1. **The step.** `command` (a shell string run by `bash -c`) or `script` (a file of `.factory/scripts/`, executable, run by its shebang), exactly one, with an optional `timeout` (`2m`, `90s`; `commandTimeout` of the pipeline, `10m`, by default) and the routing fields of a skill's step. It takes no `skill`, `model` or `handoff`. `upstream` takes the same step, with no routing.
2. **What it reads.** `BERNARD_REQUEST`, the path of the request's JSON, and `BERNARD_HANDOFF_DIR`, the absolute path of the step's handoff directory. The request is kept in the scratch folder, never in the committed record.
3. **Its result.** Exit `0` passes, `75` blocks, any other code but `126`, `127` and a signal fails with the class `default`. `126`, `127`, a signal and the timeout are a crash, which `maxCrashes` retries and then parks, as a harness crash. The timeout kills the command's process group.
4. **Its detail.** An optional `result.json` in `BERNARD_HANDOFF_DIR`, `{ failureClass?, handoff?, error? }`, strict: a malformed one is a crash. The `handoff` is redacted and committed as `handoff.json`, and is any object, with no schema. `result.json` itself is not committed. A failure class on a `0` exit is ignored with a warning.
5. **Its log.** Standard output and error, interleaved as they come, are the attempt's log and its raw output, live. The trace's `step.end` carries `exitCode`.
6. **The checks.** The config load fails on a `script` that is missing or not executable. `pnpm lint` runs shellcheck over the scripts of `.factory/scripts/`.

## Consequences

- The forge-landing issue's contract paragraph on its step, which assumed a command step of another shape, is to follow this contract; the issue is edited by a human from the pull request's description.
- `upstream` now holds two shapes, a skill's and a command's; ADR-0071 unifies them: `upstream` is a graph, written like a delivery graph.
- A script is the project's code: it runs with the runner's environment, so the secrets the runner passes reach it, and its output is redacted before the record is committed (ADR-0042).
- A command cannot ask a question: it has no open questions.
