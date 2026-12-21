# What a step may change

Accepted, amended by ADR-0059 and ADR-0060 · 2026-10-07

## Context

The overlay can give a step a write scope: the globs it may change. This keeps an agent from reaching a green result by changing what proves it, such as the non-regression tests during `implement`, without freezing files at a gate.

## Criteria

1. **Cannot be gone around**: an agent must not reach a green result by changing what proves it, and a shell command goes around harness permission rules.
2. **No freeze moment**: hashing approved files at a gate needs a freeze moment and stored hashes.
3. **Says which step may touch what**: a hash at a gate says nothing about it.
4. **Both harnesses**: the core may only rely on what both harnesses can express (ADR-0002).
5. **Another try can fix it**: the step made the mistake, and another try with the failure class can fix it.

## Options

- **Hash the approved files at a gate and refuse a pass if they changed.** It needs a freeze moment and stored hashes (2), and says nothing about which step may touch what (3).
- **A write scope per step, checked after the step, which fails it.** The overlay gives a step the globs it may change, which keeps an agent from reaching a green result by changing what proves it, without freezing files at a gate (1, 2, 3). After the step, the orchestrator lists the files it changed; a file outside the scope is restored, and the step fails with the class `out-of-scope-write` (5).
- **Harness permission rules only.** A shell command goes around them (1), and the core may only rely on what both harnesses can express (4, ADR-0002).
- **Block the step instead of failing it.** The step made the mistake, and another try with the failure class can fix it (5).

## Comparison

| Option | 1. Not gone around | 2. No freeze | 3. Which step | 4. Both harnesses | 5. Another try |
| --- | --- | --- | --- | --- | --- |
| Hash at a gate | 🟢 | 🔴 | 🔴 | ⚪ | ⚪ |
| Scope checked after the step | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 |
| Harness permission rules only | 🔴 | ⚪ | ⚪ | 🔴 | ⚪ |
| Block instead of fail | 🟢 | 🟢 | 🟢 | 🟢 | 🔴 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A write scope per step, checked after the step, which fails it. The orchestrator records the commit the step starts from, and after the step lists the files it changed. A file outside the scope is restored to that commit, and the step fails with the class `out-of-scope-write`; the restored paths go in the error. The step also receives its scope in its request. Harness permission rules can come later as a first line of defence.

## Consequences

- Scopes are opt-in per step. A step without one is not checked.
- A ticket's record (`.pipeline/`) is outside every scope: the runner writes each step's handoff there, and a step adds the files it produces for review (ADR-0017, ADR-0025).
- The runner adapter reads and restores the working copy, since it knows where the step ran. A pipeline with scopes refuses a runner that cannot.
- A blocked result is not checked: its writes stay for the human who unblocks it. A crashed run is checked before it is retried.
- The check covers the steps the orchestrator runs, not interactive steps a human runs.
- Out-of-scope work is lost; in-scope work is kept. Amended by ADR-0060: the restored changes are kept as a patch in the attempt's record folder, and a human may allow them for the ticket.
- Read isolation, such as keeping the analysis away from target code, is not covered: a read leaves no trace to check.
