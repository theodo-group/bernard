# Which forge a project is on

Accepted, amended by ADR-0036 · 2026-10-26

## Context

The core needs a forge for two things: opening a ticket's pull request, and reading its checks. Both are in one skill, `pull-request` (amended: it began as an overlay skill, with `fix-ci` reading the checks through a `ci.checks` slot). The starter overlay wrote the skill for GitHub only, and teams on Azure DevOps rewrote it, then a starter per forge overrode it. A project on GitLab had no way at all.

## Criteria

1. **The team's forge**: GitHub, GitLab and Azure DevOps, the forges the projects in sight use.
2. **Explicit over implicit**: a team on Azure DevOps would not notice it got the GitHub starter.
3. **Written once**: the git half of a pull request, and the rule that calls its checks green, are the same on every forge.

## Options

- **A required `--forge` at init, and a starter per forge that overrides the `pull-request` skill.** The forge is not in the config, and a forge is added by adding a starter (1, 2). Each starter writes the pull request and the green rule again, in its own tool's prose (3).
- **An optional `--forge`, defaulting to GitHub.** A team on Azure DevOps would not notice it got the GitHub starter (2).
- **A required `adapters.forge` in the config, behind the forge port, chosen by a required `--forge` at init.** `bernard pull-request` runs the git half and the green rule once, and the forge's half through its adapter (1, 3). A config without a forge is refused (2).

## Comparison

| Option | 1. The team's forge | 2. Explicit | 3. Written once |
| --- | --- | --- | --- |
| A starter per forge, overriding the skill | 🟠 | 🟢 | 🔴 |
| An optional `--forge` | 🟢 | 🔴 | ⚪ |
| `adapters.forge`, behind the forge port | 🟢 | 🟢 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A required `adapters.forge` in the config, behind the forge port, chosen by a required `--forge` at init. `adapters.forge` is `{ type: 'github' }`, `{ type: 'gitlab', host? }` or `{ type: 'azure-devops' }`, and a config without it is refused. `bernard init --forge github|gitlab|azure-devops` writes that forge's starter, from `fixtures/starters/<forge>/`, which sets it. No starter overrides the `pull-request` skill: the core's runs `bernard pull-request`, which drives the pull request on the forge the config names (ADR-0036). CI syncs every starter against the core.

The forge is not the tracker. Many teams on Azure DevOps track their tickets in Jira: the forge creates no work item, and the pull request's title starts with the ticket's key, which the tracker links by.

## Consequences

- A forge is added by an adapter of the forge port, one branch of `createForge` in `bin.ts` (ADR-0038), a starter and a type of `adapters.forge`.
- Each adapter signs in as the developer, with the forge's own tool: `gh auth login`, `glab auth login`, `az login`. A GitLab token forwarded to a Coder workspace waits for a project that needs it.
- Amended by ADR-0036: the `pull-request` skill and `bernard pull-request` are gone. The git half and the green rule are in `bernard merge` and `bernard ready-for-review`, which go through the forge port as the command did.
