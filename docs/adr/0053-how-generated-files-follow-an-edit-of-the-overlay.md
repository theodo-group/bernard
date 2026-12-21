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

- The claude-code harness emits `.claude/hooks/sync-factory.sh`, a generated file in the lock, and merges into `.claude/settings.json` one `PostToolUse` group: matcher `Edit|Write|MultiEdit|NotebookEdit`, the command `[ -f "$CLAUDE_PROJECT_DIR/.claude/hooks/sync-factory.sh" ] || exit 0; sh "$CLAUDE_PROJECT_DIR/.claude/hooks/sync-factory.sh"`, a 60 s timeout. A sync replaces that command wherever it is and keeps every other setting and hook. It refuses settings whose `hooks` or `hooks.PostToolUse` has another shape rather than overwrite them.
- The script exits 0 when `CLAUDE_PROJECT_DIR` is empty, when `.factory/node_modules/.bin/bernard` is not an executable file, or when `node` is not on the `PATH`. It skips, without starting node, a payload that does not contain `.factory`, then pipes the payload to `bernard sync --hook`.
- `bernard sync --hook` syncs only when the payload's `file_path` or `notebook_path`, resolved against the session's directory, lies in `.factory/`, compared as given, through symlinks, and with only its folder resolved, against `.factory/` as given and resolved. `node_modules/` and `factory.lock.json` do not count. When the sync fails, it prints the reason on stderr and exits 2: Claude Code hands it to the session, which fixes the overlay.
- Every writing `bernard sync` takes a lock, a file in the OS temp folder named after the project's real path, so no checkout sees it. A second sync waits for it, 30 s at most, then fails naming the process that holds it. A lock whose process is gone is taken over.

## Consequences

- A project on Claude Code commits `.claude/hooks/sync-factory.sh` and a `PostToolUse` entry in `.claude/settings.json`; the lock lists both.
- An edit through `Bash` (`sed -i`, a script) does not trigger the hook: the agent runs `bernard sync` itself, as before.
- A step whose write scope covers `.factory/**` also needs the generated files in its scope (`.claude/**`), since the hook writes them during the step.
- A teammate whose installed bernard predates `--hook` gets a usage error on edits of `.factory/` until they reinstall the factory, as `bernard sync` already asks them to.
- Pi and GitHub Copilot get no hook: their harness packages would each need their own.
