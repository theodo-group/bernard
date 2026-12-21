# Support for GitHub Copilot

Accepted, amended by ADR-0058 · 2026-10-26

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

Render for the GitHub Copilot CLI, into `.github/`. GitHub Copilot becomes a third harness, `copilot`, next to the two of ADR-0002, which still holds: one harness per project.

`bernard sync` renders the core for the GitHub Copilot CLI, into the folders it reads in a project: skills in `.github/skills/<name>/SKILL.md`, agents as custom agents in `.github/agents/<name>.agent.md`. The context file is `AGENTS.md`, and a subagent is launched with the `task` tool. The neutral tools map to Copilot's aliases: `read`, `edit` for `write` and `edit`, `execute` for `bash`, `search` for `grep`, `find` and `ls`. A tier is emitted only when `models.copilot` maps it, as on Pi.

`bernard run` drives a step as `copilot -p` (ADR-0005), with `--output-format json`, `--allow-all`, `--trust-folder` so that the project's skills and agents load, and `--no-ask-user`. Two differences with Claude Code shape the driver:

- In prompt mode, Copilot does not expand a skill's slash command. The prompt names the skill's file, `.github/skills/<skill>/SKILL.md`, for the session to read and follow.
- Copilot has no structured output. The prompt carries the answer's JSON Schema (ADR-0025), the answer is the last ```json block of the session's last top-level message, and Zod checks it. An answer that does not match is a crash, as on the other harnesses: the step is rerun, never logged as an attempt.

The session reads its token from `COPILOT_GITHUB_TOKEN`, `GH_TOKEN` or `GITHUB_TOKEN`, and the driver passes it alone to the runner. Copilot reports AI credits, not dollars: the run's log shows them in place of a cost.

## Consequences

- The core may only rely on what the three harnesses can express. A skill reads as plain instructions: it cannot count on being invoked by its slash command.
- A Copilot answer is only as constrained as the model follows the schema: the reruns on a mismatch cost AI credits.
- `.github/` holds the project's workflows too: `bernard sync` only writes the paths its lock lists, and refuses to overwrite a file of the project's.
