# The overlay and harness rendering

How a project adapts the core, how a prompt reaches a session, and what `bernard sync` writes for each harness.

- **A project configures it in**: [The overlay](../overlay.md), [Prompts, slots and skills](../overlay/prompts.md) and [Handoffs](../overlay/steps.md#handoffs).
- **Its words**: _Overlay_, _Prompt_, _Slot_, _Skill_, _Subagent_ and _Harness_ in the [glossary](../glossary/factory-structure.md).

## The harnesses

- A project has one team harness, `claude-code`, `pi` or `copilot`, and its generated files are written for it (ADR-0002, ADR-0026).
- A [local config](../overlay.md#local-config) changes the harness of one machine's sessions only, and only to one that reads the team's files.
- What is rendered, and what a core pipeline scopes by rendered folders, follows the team's harness, whatever the local one.
- Each harness is a package with a `HarnessTarget`: the folders it renders, what a prompt reads of it, and the files it emits.
- `render` imports no harness, and a harness imports neither another harness nor the CLI.
- A core prompt names a harness's tools and files through its context, never by one harness's name for them.

## Loading the overlay

- `@theodo/bernard/config` and `/prompts` are the running bernard's own, so a config loads where the package is not installed.
- `.factory/pipelines.ts` alone sets `pipelines`, `segments` and `handoffs`, and the whole is validated as one config.
- The load renders the skills, so a skill that cannot render fails every command that loads the config.
- A prompt's params are checked when the config loads (ADR-0078).

## Slots

- The core's slots and the project's `ownSlots` form one declaration. An own slot cannot take a core slot's top-level name (ADR-0079).
- A leaf is text, a function of the prompt's context, or `required()`. A fragment the prompts share is a slot with a default.
- A function is run when a prompt first reads it, once per context. A slot that reads itself is an error.
- Nothing overrides a core prompt, and there is no template language: a project passes its own prompt in a graph it rebuilds (ADR-0079).

## Where a prompt goes

| Prompt of | Reaches |
| --- | --- |
| An agent step | Its session, at launch. No file is rendered (ADR-0078) |
| An upstream interactive step | A rendered skill of the step's name, which only a human calls |
| An entry of `skills` | A rendered skill of its key |

- A session's prompt text is written when it starts, from the config the driving process loaded, and the driver hands it over (ADR-0078).
- A run records a prompt's params and its subagents' names, never its text. A [resume](../overlay/pipeline.md#run-a-pipeline) refuses other ones (ADR-0078).
- A session does not start either when the config gives its step other params or subagents than the request.
- A step's subagents go to that session only. A skill's are rendered beside it.

## What a session is started with

| | Claude Code, `claude -p` | GitHub Copilot, `copilot -p` |
| --- | --- | --- |
| Step's prompt | The prompt | In `<step>` of the one prompt |
| Request and answer's contract | Appended to the system prompt | The request and how to answer at that prompt's head, the answer's schema at its end |
| Subagents | `--agents`, in a file of the step's folder when long | In `<subagents>`, each run as a `general-purpose` agent |
| A subagent's tools and model | Kept | Dropped |
| Effort | The step's or the tier's | None |

- Pi has no driver. How each answer is read is in [Handoffs and review](handoffs-and-review.md#the-answer).
- A Copilot session allows every tool, trusts the folder so that the project's skills and agents load, and asks nobody.
- It gets [one token](harness-credentials.md#the-choice).

## What sync renders

- The entries of `skills` and each upstream interactive step, with the subagents they list.
- Two skills of one name that render the same are one. Two that differ are refused, and so are two different subagents of one name.
- Every skill and agent file carries the notice that it is generated.
- `.factory/README.md`, on every harness: links to the guides and the changelog on GitHub, at the tag of the running version.
- It reads the team's config, never a local one.

| Harness | Skills | Subagents | Besides |
| --- | --- | --- | --- |
| Claude Code | `.claude/skills/` | `.claude/agents/<name>.md` | The [sync hook](#the-sync-hook) and its entry in `.claude/settings.json` |
| Pi | `.pi/skills/` | `.pi/agents/<name>.md` | `pi-subagents`, pinned in `.pi/settings.json` (ADR-0008) |
| GitHub Copilot | `.github/skills/` | `.github/agents/<name>.agent.md` | Nothing |

- A subagent's tools are [mapped per harness](../../core/README.md#subagent-tools), and its tier to the harness's model, when mapped.
- Pi and Copilot skills drop `argumentHint`. A Pi subagent inherits the project's context file.

## What sync owns

- `.factory/factory.lock.json` lists each generated file with its hash, the bernard version, the harness and the default delivery graph's hash.
- Outside a merged settings file, sync overwrites or deletes a file only while it is the one the lock records. Otherwise it refuses, and writes nothing (ADR-0078).
- Every file of the last lock that this render lacks is deleted, with the folders it leaves empty.
- A settings file of the harness the project left loses the factory's entries only, and is deleted when nothing else is in it.
- A settings file is merged: read, changed and written back, and never refused for a hand edit. One that cannot be read stops the sync before it writes anything.
- A bernard older than the lock's refuses to sync, before it loads the config.
- `--check` writes nothing, and fails on a file or a lock that differs from what sync would write.
- Sync warns of a core default delivery graph that changed, when a project has its own, and of a [step with no handoff](handoffs-and-review.md#named-handoffs).
- When an older bernard wrote the lock, a sync names both versions and the installed `CHANGELOG.md`, with `--check` and when it refuses too.
- `bernard init` copies neither the starter's lock nor its README, which the project's first sync writes.
- One writing sync runs at a time per project, under a lock in the OS temp folder, named after the project's real path (ADR-0053).
- A second one waits 30 s, then fails naming the holder. A lock whose process is gone is taken over.

## The sync hook

Only Claude Code gets one (ADR-0053).

- Sync emits `.claude/hooks/sync-factory.sh` and one `PostToolUse` group: `Edit|Write|MultiEdit|NotebookEdit`, a 60 s timeout.
- It replaces its own command wherever it is under `PostToolUse` and keeps the other settings and hooks. It refuses `hooks` or `PostToolUse` of another shape.
- It does nothing when the script is gone, with no `CLAUDE_PROJECT_DIR`, no `node`, or no executable `.factory/node_modules/.bin/bernard`.
- The script starts no node for an edit whose payload does not contain `.factory`.
- `bernard sync --hook` syncs only for an edited file in `.factory/`, paths compared as given and through symlinks.
- `node_modules/` and the lock file do not count. A refused sync exits 2, which hands its reason to the session.
- After an upgrade, it hands the session the notice of the changelog as `additionalContext`, or after the reason of a refusal.

## The factory's own repo

- Its `.claude/` and the fixtures' generated files are committed, rendered from the core of the same commit (ADR-0016).
- `pnpm check sync` fails when one of them differs from what sync writes.

## Where it lives

- `packages/cli/src/config.ts`: the load, the virtual modules and the local config.
- `packages/contracts/src/config.ts` and `harness.ts`: the schema, and the harness a local one may be.
- `packages/contracts/src/prompt/`: prompts, params, subagents and slots.
- `packages/render/src/`: the skills, the subagents and what a harness target is.
- `packages/harness-claude-code/src/`, `packages/harness-copilot/src/`, `packages/harness-pi/src/`: each harness's files, and the drivers of Claude Code and Copilot.
- `biome.json`: the imports `render` and the harnesses may not make.
- `packages/cli/src/overlay/`: the prompt of a launch, the recorded prompts, the lock, the README, the notice of an upgrade and the generated files.
- `packages/cli/src/sync/`: the sync, its lock, its warnings and the hook.
- `packages/cli/src/commands/delivery/sync.ts`: `--check` and `--hook`.
- `scripts/checks/run.sh`: the `sync` check.

## Decisions

- [ADR-0002](../adr/0002-which-harness-a-project-runs-on.md): one harness per project.
- [ADR-0016](../adr/0016-which-core-the-factory-repo-runs.md): the factory renders the core it ships.
- [ADR-0026](../adr/0026-support-for-github-copilot.md): GitHub Copilot as a third harness.
- [ADR-0053](../adr/0053-how-generated-files-follow-an-edit-of-the-overlay.md): a hook syncs after an edit of the overlay.
- [ADR-0078](../adr/0078-where-an-agent-steps-prompt-comes-from.md): a step carries its prompt, and only skills are rendered.
- [ADR-0079](../adr/0079-how-a-project-adapts-the-cores-prompts.md): parameters and slots, and no override.
