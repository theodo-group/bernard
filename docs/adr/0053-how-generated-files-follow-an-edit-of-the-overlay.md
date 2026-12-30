# How generated files follow an edit of the overlay

Accepted · 2026-11-13

## Context

`bernard sync` renders the core and `.factory/` into the harness's native files (ADR-0003), and `bernard sync --check` fails CI when they differ (ADR-0016). An agent that edits `.factory/`, in a project's own session or in a pipeline step, must remember to run `bernard sync` afterwards. When it forgets, the session goes on with skills that do not say what the overlay now says, and the pull request goes red on `check:sync`. Claude Code runs a project's hooks after each tool call, with the edited file's path on stdin, so the harness itself can sync after an edit.

The hook must never stand in the way of a session. A project can have the generated settings without bernard installed: a fresh clone before `pnpm --dir .factory install`, a workspace that installs only the app, or a machine without node.

## Criteria

1. **Generated files never lag the overlay**: the session that edits `.factory/` sees the rendered result at once, and the next check finds nothing to do.
2. **Never blocks a session**: wherever bernard cannot run, an edit goes through as if there were no hook.
3. **Safe on any edit**: a path outside `.factory/`, a symlink, a `..`, a malformed payload or parallel edits never sync the wrong project, sync for nothing, or leave half-written files.
4. **Nothing for the project to set up**: the project gets it from `bernard sync`, as it gets the skills.
5. **Simple** (CLAUDE.md): one mechanism, explicit about what it touches.

## Options

- **The agent runs `bernard sync` (today).** Nothing to install (4, 5), but it is the step agents forget (1).
- **A file watcher.** A process watches `.factory/` and syncs on change (1), but someone starts it and keeps it running in every session and workspace (4), and it reacts to every editor's save, not only the agent's (5).
- **A git hook.** A pre-commit hook syncs and stages the generated files. The session works with stale skills until it commits (1), and a git hook is installed per clone, outside what the project commits (4).
- **A Claude Code PostToolUse hook rendered by sync.** `bernard sync` writes `.claude/hooks/sync-factory.sh` and adds its entry to `.claude/settings.json`, keeping the project's own settings. After each `Edit`, `Write`, `MultiEdit` or `NotebookEdit`, the script runs `bernard sync --hook`, which syncs only when the edited file is in `.factory/` (1). The script exits 0 without a project dir, an installed and executable bernard, or node, and the command exits 0 when the script is gone (2). The path is checked in TypeScript, as given and through symlinks, outside `node_modules/` and the lock, and every writing sync takes a lock, so parallel edits sync one after the other (3). It comes with the skills (4). It covers Claude Code only: Pi and GitHub Copilot keep today's way (5).

## Comparison

| Option | 1. Never lags | 2. Never blocks | 3. Safe on any edit | 4. No setup | 5. Simple |
| --- | --- | --- | --- | --- | --- |
| The agent runs sync | 🔴 | 🟢 | 🟢 | 🟢 | 🟢 |
| A file watcher | 🟢 | 🟠 | 🟠 | 🔴 | 🔴 |
| A git hook | 🟠 | 🟠 | 🟢 | 🔴 | 🟢 |
| A PostToolUse hook rendered by sync | 🟢 | 🟢 | 🟢 | 🟢 | 🟠 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A Claude Code PostToolUse hook rendered by sync.

- `bernard sync` renders the hook with the other generated files and registers it in the project's Claude Code settings, keeping the rest of them.
- After a file edit of the session, it syncs when the edited file is in the overlay, and only then.
- Where bernard cannot run, it does nothing. A sync that refuses hands its reason to the session, which fixes the overlay.
- Writing syncs of a project run one at a time.

## Consequences

- A project on Claude Code commits the hook and its registration.
- An edit made through a shell command starts no hook: the agent runs `bernard sync` itself.
- A step that may write the overlay also needs the generated files in its write scope, since the hook writes them during the step.
- Pi and GitHub Copilot get no hook: their harness packages would each need their own.
