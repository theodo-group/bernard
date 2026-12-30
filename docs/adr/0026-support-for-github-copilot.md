# Support for GitHub Copilot

Accepted · 2026-10-26

## Context

Teams whose organisation standardises on GitHub Copilot cannot run the factory on Claude Code or Pi.

## Criteria

1. **Teams on Copilot can run it**: teams whose organisation standardises on GitHub Copilot cannot run the factory on Claude Code or Pi.
2. **Files for their harness**: the agents' format differs between harnesses, and a project should see which harness its files are for.
3. **A constrained answer**: Copilot has no structured output, and an answer that does not match its schema costs a rerun, in AI credits.

## Options

- **Render into `.claude/`, which Copilot also reads.** The agents' format differs, and a project would not see which harness its files are for (2).
- **Render for the GitHub Copilot CLI, into `.github/`.** GitHub Copilot becomes a third harness, `copilot` (1), and `bernard sync` renders the core into the folders the Copilot CLI reads in a project, `.github/skills/` and `.github/agents/` (2). Copilot has no structured output: the prompt carries the answer's JSON Schema and Zod checks it, so a Copilot answer is only as constrained as the model follows the schema, and the reruns on a mismatch cost AI credits (3).
- **Wait for a structured-output flag.** The schema in the prompt, checked after the session, costs a rerun only on a mismatch, as ADR-0025 accepts for Pi's loose cases (3).

## Comparison

| Option | 1. Runs on Copilot | 2. Files for their harness | 3. Constrained answer |
| --- | --- | --- | --- |
| Render into `.claude/` | ⚪ | 🔴 | ⚪ |
| Render for Copilot, into `.github/` | 🟢 | 🟢 | 🟠 |
| Wait for a structured-output flag | 🔴 | ⚪ | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

Render for the GitHub Copilot CLI, into `.github/`. GitHub Copilot becomes a third harness, next to the two of ADR-0002, which still holds: one harness per project.

`bernard sync` writes the skills and agents where the Copilot CLI reads them in a project, and `bernard run` drives a step as a headless Copilot session (ADR-0005). Copilot has no structured output: the prompt carries the answer's schema (ADR-0025), and the answer is checked against it after the session. An answer that does not match is a crash, as on the other harnesses.

Copilot reports its usage in AI credits, not dollars, and the run shows them in place of a cost.

## Consequences

- The core may only rely on what the three harnesses can express.
- A Copilot answer is only as constrained as the model follows the schema: a mismatch costs AI credits.
- `.github/` holds the project's workflows too: `bernard sync` touches only what it generated, and refuses to overwrite a file of the project's.
