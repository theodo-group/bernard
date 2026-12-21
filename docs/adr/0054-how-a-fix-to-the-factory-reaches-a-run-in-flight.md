# How a fix to the factory reaches a run in flight

Accepted · 2026-11-25

## Context

A run stalls on a bug of the factory, the fix lands on main, and someone resumes the run, expecting the fix to apply. It does not: agents keep claiming that a resume is enough, and it is not. A resumed run executes code from several places, and only the first follows main:

1. **The launcher**, the `bernard` on the developer's machine that sends `bernard resume` or the viewer's launch: the developer's checkout.
2. **The orchestrator**, in the feature's working copy (ADR-0047): the `bernard` of `.factory/node_modules/.bin`, so the version the feature branch pins. In this repo it is `packages/cli/src` of the feature branch (ADR-0016): the code the feature works on drives the feature, and a feature that changes the orchestrator drives itself with its unfinished code.
3. **The steps**, in the tickets' working copies: the `.claude/` rendered on the ticket branch, cut from the feature branch, cut from an older base.
4. **The workspaces**: the feature's workspace is never updated (`update: false`), and a ticket's is updated to the active template version, on a local Coder only (ADR-0064). The tools the template installs in the home volume, `claude`, `gh`, `coder` and `jq`, are installed only when missing, so they keep their first version.
5. **The records**: the attempts the bug failed stay in the record, and count against the step's retries (ADR-0020).

Nothing says so either: a resume prints nothing about the version it runs, and `docs/recipes/operate.md` tells a human to park a ticket and "run it again once it is fixed".

## Criteria

1. **The fix reaches the run**: a fix to the orchestrator, to the template, or to a core skill applies to the run's next step, and the attempts the bug failed stop blocking it.
2. **Says what runs**: a resume tells, to a human or an agent reading its output, when the factory it runs is behind the base branch's, so nobody claims a resume took a fix it did not.
3. **The code under work does not drive itself**: a feature's unfinished changes to the factory do not run its own pipeline.
4. **Explicit over implicit**: branches, workspaces and records change only when a human asks or approves, and the run says what it changed.
5. **A shared Coder is not taken over**: a Coder that others use changes for them only when a human promotes a version (ADR-0064).

## Options

How a run takes a newer factory:

- **Today: resume as is.** Nothing changes (4, 5), but no layer past the launcher takes the fix (1), and nothing says so (2).
- **Context only.** A doc of what a resume runs, and a rule in `CLAUDE.md`. Agents may read it (2 🟠), but the fix still reaches nothing (1).
- **Detect and tell.** `bernard resume` compares the run's factory with the base branch's, and names each gap. Says what runs (2), but the human brings each layer up by hand (1 🟠).
- **Update on every resume.** Every resume brings the run onto the base's factory. The fix always reaches the run (1), but a resume merges branches and rebuilds workspaces unasked (4).
- **Detect, ask, and update on `--update-factory`.** The resume detects a run behind the base, names each gap and asks whether to update its factory; `--update-factory` does it without asking. The fix reaches the run (1), the run says what it runs and what it changes (2, 4).

Which `bernard` drives a run:

- **Today: the feature branch's.** Runs the code under work (3), and a fix reaches it only once the feature branch merges the base.
- **The launcher's.** Two people resuming the same run drive it with two versions, an unpushed local build among them (4).
- **The base branch's tip, installed apart from the code under work.** Every machine that resumes gets the same one, a feature never drives itself (3), and a fix on the base reaches the orchestrator once installed (1).

Which template builds a workspace:

- **Today: the active version.** A pushed version is not used until promoted, and on a shared Coder bernard pushes nothing (1, 5).
- **Promote on every Coder.** Reaches the run (1), but changes a shared Coder for everyone (5).
- **The version the branch's lock pins.** `bernard sync` writes the template's hash in `.factory/factory.lock.json`, and each workspace is created from, and moved to, the version its own branch's lock names, pushed without being promoted when the Coder lacks it. The template follows the branches, a merge carries it forward (1), it is in the diff (4), and no one else's workspace changes (5).

## Comparison

| Option | 1. Fix reaches the run | 2. Says what runs | 3. Code under work | 4. Explicit | 5. Shared Coder |
| --- | --- | --- | --- | --- | --- |
| Resume as is | 🔴 | 🔴 | ⚪ | 🟢 | 🟢 |
| Context only | 🔴 | 🟠 | ⚪ | 🟢 | 🟢 |
| Detect and tell | 🟠 | 🟢 | ⚪ | 🟢 | 🟢 |
| Update on every resume | 🟢 | 🟢 | ⚪ | 🔴 | ⚪ |
| Detect, ask, `--update-factory` | 🟢 | 🟢 | ⚪ | 🟢 | ⚪ |
| The feature branch's `bernard` | 🔴 | ⚪ | 🔴 | ⚪ | ⚪ |
| The launcher's `bernard` | 🟢 | ⚪ | 🟢 | 🔴 | ⚪ |
| The base tip's `bernard` | 🟢 | ⚪ | 🟢 | 🟢 | ⚪ |
| The active template version | 🔴 | ⚪ | ⚪ | 🟢 | 🟢 |
| Promote on every Coder | 🟢 | ⚪ | ⚪ | 🟢 | 🔴 |
| The version the branch's lock pins | 🟢 | ⚪ | ⚪ | 🟢 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

Detect, ask, and update on `--update-factory`; the base tip's `bernard` drives the run; each workspace runs the template its branch's lock pins. They are the only options with no 🔴 and no 🟠.

- **The driving `bernard`.** The orchestrator runs the `bernard` of the base branch's tip, installed in the feature's working copy apart from the code under work: a second checkout of `origin/<base>`, with its own install, beside `~/work`. In this repo it is the base's source; in a project, the `.factory/` the base pins. The run session starts it (ADR-0047), and installs it again when the base moved since the last install.
- **The template's pin.** `bernard sync` writes the hash of the template folder (ADR-0064) in `.factory/factory.lock.json`, and `sync --check` fails when it is stale. A workspace is created with `--template-version <hash>` from its branch's lock, and moved to that version by a build on it, through Coder's API, before a step runs there. A version Coder lacks is pushed without being promoted, on any Coder. Promoting stays a human's, on a shared Coder: bernard prints the command. On a local Coder, bernard promotes it as before.
- **What is behind.** A run's factory is behind when the base branch's lock names another factory version, another template hash, or other generated files than the feature branch's lock, or when a workspace's home holds a tool at another version than the template pins.
- **The check.** `bernard resume`, from the terminal or the viewer, checks whether the run's factory is behind before it starts the run session. When it is, it names each gap, with the version the run has and the base's, and says that a resume without the update runs the old factory. At a terminal, or in the viewer, it asks `Update the factory of this run? [Y/n]`. Without either, it refuses, naming `--update-factory`. The message is written for an agent reading the output as much as for a human: it is the context an agent gets, when it needs it.
- **`--update-factory`.** It merges the base branch into the feature branch, then the feature branch into each ticket branch in flight, and pushes them; a conflict stops the update, naming the branch and its files, with nothing recorded. It moves each workspace of the run to the template its branch's lock now pins, and reinstalls the tools whose version differs. It writes a `factory` line in the feature's record, with the factory version and the template hash. Each step whose last attempt failed, or whose retries are used up, runs again as its next attempt: the attempts before the `factory` line no longer count against its retries, and stay in the record. A block a human set stays (ADR-0049).
- The run prints each layer it updated, from which version to which.

This amends ADR-0016, whose orchestrator ran the source of the feature branch; ADR-0020, whose replay counts a step's retries from its last `factory` line; ADR-0047, whose run session starts the base's `bernard`; and ADR-0064, whose workspaces follow the active version and whose shared Coder got no push.

## Consequences

- A fix to the factory reaches a run in flight through one command, which says what it changed.
- An update brings all of the base into the feature and its tickets, not only the factory: their pull requests show the merge.
- A feature of this repo that changes the orchestrator is driven by main's orchestrator until it lands.
- A shared Coder collects unpromoted template versions, one per pinned hash: its admin prunes them.
- The lock changes whenever core's `main.tf` or the project's Dockerfile does, so `check:sync` fails until it is synced.
- `docs/recipes/operate.md`'s "run it again once it is fixed" names `--update-factory` once it ships.
