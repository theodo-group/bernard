# What the core's merge and ready-for-review do

Accepted, amended by ADR-0056 · 2026-10-29

## Context

ADR-0015 left merging, resolving conflicts with the base and applying a reviewer's comments to the projects, and ADR-0004 keeps external tools out of the core. Folding `fix-ci` into `pull-request` (ADR-0015, ADR-0027) gave the core a `pull-request` skill that did more than open the pull request: it needed the branch up to date with its base to get a meaningful green, and a forge, which the forge port gives it (ADR-0027).

Most of that skill was a deterministic command, `bernard pull-request`: the merge of the base, the push, the pull request, the wait for the checks. Running it in a harness session cost tokens and added variance, and a flaky check could not be told from a failing one. ADR-0052 made a command step, and ADR-0056 made the end of a ticket and of a feature a drawn step. The core's delivery has to be rebuilt on both: what is a model's job, and what is a command's.

## Criteria

1. **Deterministic where it can be**: the git and forge work runs with no session, no tokens and no variance.
2. **A meaningful green**: the checks that decide are those of a branch up to date with its target.
3. **History kept**: no force push, because the orchestrator and other branches sit on the branch's history.
4. **Atomic commits**: the session commits, grouped by meaning. The ticket's record and scratch files stay out of them.
5. **Written once**: every project would otherwise write the same steps, for its forge.

## Options

- **The `pull-request` skill drives `bernard pull-request`, as before.** One session commits, resolves, runs the command, reads its text (`CI_GREEN`, `RESUME:`, `STOP_REASON`) and fixes a red CI. The model sits between the command and the orchestrator, so its work is no longer deterministic (1 🔴). It meets 2 to 5.
- **Each project's own steps.** Every project writes the same skill for its forge (5 🔴).
- **Rebase onto the target and force-push.** The orchestrator's commits and a stacked base sit on the branch's history, so a force push rewrites what others stand on (3 🔴).
- **Commit everything left in the working copy from the command.** It would stage the ticket's record and scratch files (4 🔴).
- **Two core segments, each a skill, a command and a fix.** `merge` and `ready-for-review` (ADR-0056) hold a step that prepares the branch with the `prepare` skill (`prepare`, `describe`), a command step that does the git and forge work (`land`, `publish`), and a skill that fixes a red CI (`ci-fix`). The command reports through its exit code and `result.json` (ADR-0052), so the graph routes on it and no model reads it (1 🟢). The command merges the target into the branch, so the checks are those of an up to date branch (2). The skills commit in atomic commits (4). It meets 3 and 5.

## Comparison

| Option | 1. Deterministic | 2. Meaningful green | 3. History kept | 4. Atomic commits | 5. Written once |
| --- | --- | --- | --- | --- | --- |
| One `pull-request` skill and its command | 🔴 | 🟢 | 🟢 | 🟢 | 🟢 |
| Each project's own steps | ⚪ | ⚪ | ⚪ | ⚪ | 🔴 |
| Rebase and force-push | 🟢 | 🟢 | 🔴 | ⚪ | 🟢 |
| Commit everything from the command | 🟢 | 🟢 | 🟢 | 🔴 | 🟢 |
| Two segments: skill, command, fix | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

Two core segments, each a skill, a command step and a fix step. They are core defaults: a project overrides one by declaring a segment of the same name (ADR-0010), and never renames it. `@theodo/bernard/config` exports them as the constants `MERGE_SEGMENT` and `READY_FOR_REVIEW_SEGMENT`: a project that changes one step spreads the constant down to that step, and the load merges nothing, so a declared segment replaces the core's whole.

```
merge
prepare (skill) ──▶ land (command: bernard merge) ──passed──▶ exit `merged`
    ▲                   │ failed: ci-red        ▲
    │ conflict |        ▼                       │
    │ uncommitted   ci-fix (skill) ─────────────┘
    └───────────────────┘

ready-for-review
describe (skill: prepare) ──▶ publish (command: bernard ready-for-review) ──passed──▶ exit `ready`
    ▲                   │ failed: ci-red        ▲
    │ conflict |        ▼                       │
    │ uncommitted   ci-fix (skill) ─────────────┘
    └───────────────────┘
```

- **The skills.** One skill, `prepare`, serves both segments: the step `prepare` of `merge` and the step `describe` of `ready-for-review` run it. It groups the change into atomic commits, resolves a conflict with the target, commits what remains uncommitted, and runs the project's checks. It pushes nothing and touches no target branch. Two skills would say the same commits, conflict and checks twice, and drift. What differs is the handoff, which goes by the step's name (ADR-0025): the step `describe` answers with the `describe` handoff, so the skill also writes what the pull request says, in the `description` of its handoff. It is a union on `kind`, so that the schema, not the command, refuses a description that lacks a field: `{ kind: 'ticket', title, body }` for a ticket's own pull request, `{ kind: 'feature', featureTitle, featureSection, featureCloses? }` for the feature's, every field required in its kind but `featureCloses`. The command writes the pull request of the kind it reads. No free text goes on a command line. `ci-fix` reads the failed checks from the failed step's handoff and their logs through `--failed-log`, fixes the cause and commits. It pushes nothing: the command after it does. `maxFailures` bounds the rounds of fixes.
- **`bernard merge`** lands the branch on its merge target, as a fast-forward push that is never forced. A ticket's target is the feature's branch, or the base branch under `per-ticket` (ADR-0051), and a feature's is the base branch. It merges the target into the branch, pushes the branch, waits for the checks the project's CI runs on a push, unless the project set `adapters.forge.waitForPushChecks` to `false`, then lands. A push the remote refuses because the target moved is fetched, merged and tried again, five rounds at most. That merge makes a commit no check ran on: when the project waits for the checks of a push, the command pushes it and waits for its checks before each new try, so that what lands is always a commit whose checks were green (criterion 2). Past the five rounds, or the command's cap, which the retries share and whose message then says how many times the target moved, it stops as blocked. A branch already merged, or whose files are on the target already as after a squash merge, passes without a push, so a retry or a replay runs it twice safely.
- **`bernard ready-for-review`** merges the target into the branch, pushes it, opens the pull request when none is open or updates the open one, and waits until it is ready for the team: green checks, no conflict with its target. It is the only writer of the description, which it reads from `describe`'s latest handoff, and it never changes a title a human edited. A pull request that conflicts with its target has no check either, so the command reads that first, brings the branch up to date once, and waits again.
- **The commands' result** follows ADR-0052. They read `BERNARD_REQUEST` and `BERNARD_HANDOFF_DIR`, and keep no state.

  | Stop | Exit | `result.json` | Goes to |
  | --- | --- | --- | --- |
  | green, landed or ready | `0` | passed | the exit |
  | conflict with the target | `1` | `failureClass: 'conflict'` | `prepare` / `describe` |
  | uncommitted work | `1` | `failureClass: 'uncommitted'` | `prepare` / `describe` |
  | red checks | `1` | `failureClass: 'ci-red'`, `handoff.failedChecks: [{ name, state, link }]` | `ci-fix` |
  | forge or remote unreachable, a push refused, no check registered, checks that never conclude or wait on an approval | `75` | blocked | a human |
  | usage | `2` | failed, class `default` | the step's default route |

  The forge's half, finding and opening the pull request, reading the checks and the log of a failed one, goes through the forge port, to the adapter `adapters.forge` names (ADR-0027). The skills name no forge tool (ADR-0004).
- **A project without continuous integration**, or one that wants no sync, overrides the segment, or one of its steps' skills, as it overrides any core content (ADR-0010). A branch with no check registered stops the command as blocked: a project without CI declares it, and no run judges it. For the checks of a push, the declaration is one field of the config, `adapters.forge.waitForPushChecks`, `true` by default: set to `false`, `bernard merge` lands without reading the CI at all. It is the project's, not a step's or a pipeline's: whether the CI runs on a push without a pull request is a fact of the repository, the same for every graph. `bernard ready-for-review` always waits for its pull request's checks.

## Consequences

- Rewrites the `pull-request` skill and `bernard pull-request`: the skill is gone, and `bernard pull-request` is split into `bernard merge` and `bernard ready-for-review`, on shared code. `CI_GREEN`, `RESUME:` and `STOP_REASON` go with the model that read them.
- Amends ADR-0015 for the sync: the core resolves a conflict with the target, in the `prepare` skill, before the branch lands or its pull request is made ready. Merging a pull request and applying a reviewer's comments stay the team's, unless a graph writes `merge` after a gate (ADR-0056).
- Amends ADR-0043: the core ships segments of its own, `merge` and `ready-for-review`, which a project overrides.
- The green rule is written once, in the commands, and fail-closed: once the 90 seconds every check has to register are over, two reads of the checks, a poll apart, give the same set, every one passed, under a 9-minute cap. Each adapter maps its forge's states to `passed`, `failed`, `pending` and `approval`: GitHub counts a skipped or neutral check as passing, GitLab a job allowed to fail, and Azure DevOps reads only its build and status policies, the others being the team's review. A check that registers after the window is not waited for. A command step's `timeout` covers the wait.
- The step that runs `bernard ready-for-review` is named `publish`, as a step cannot share its exit's name.
- Azure DevOps has no state for a run that waits on a person: such a build reads as pending, and ends as blocked. It cannot serve a build's log through `az`: `--failed-log` prints the build's link back, and `ci-fix` reads the cause from the project's checks run locally.
- The commands run the `bernard` the project installs in `.factory/`: the local runner puts the checkout's `.factory/node_modules/.bin` first on a session's PATH, since a worktree has only the files its branch tracks, and the reference Coder template installs `.factory/` and does the same in each workspace.
- A project with no forge, such as the demo, spreads the two constants and swaps the command of `land` and `publish` for scripts of `.factory/scripts/` that keep the same exit codes and `result.json`.
