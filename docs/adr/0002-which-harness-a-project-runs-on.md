# Which harness a project runs on

Accepted, amended by ADR-0026 · 2026-10-05

## Context

The core runs on both Claude Code and Pi, so teams can use the coding agent they prefer.

## Criteria

1. **Teams' choice of agent**: teams can use the coding agent they prefer, and Pi is a requirement.
2. **Reproducible autonomous runs**: autonomous runs stay reproducible.
3. **One overlay to maintain**: overlays don't have to be maintained twice, nor work on both harnesses.

## Options

- **Each developer picks their harness within a repo.** Every overlay would have to work on both harnesses (3).
- **Both harnesses, one per project.** The core runs on both Claude Code and Pi, so teams can use the coding agent they prefer (1). Each project's overlay targets only its harness: autonomous runs stay reproducible (2), and overlays don't have to be maintained twice (3).
- **Claude Code only.** Pi is a requirement (1).

## Comparison

| Option | 1. Teams' choice | 2. Reproducible runs | 3. One overlay |
| --- | --- | --- | --- |
| Each developer picks | 🟢 | 🔴 | 🔴 |
| Both harnesses, one per project | 🟢 | 🟢 | 🟢 |
| Claude Code only | 🔴 | 🟢 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

Both harnesses, one per project. Each project picks one harness, and its overlay targets only that one: autonomous runs stay reproducible, and overlays don't have to be maintained twice.

## Consequences

- The core may only rely on what both harnesses can express (see ADR-0003, ADR-0005, ADR-0008). Amended by ADR-0026: GitHub Copilot is a third harness, still one per project.
- Pi support is designed in from the start but will only be validated once a pilot project adopts it. The first pilots run on Claude Code.
