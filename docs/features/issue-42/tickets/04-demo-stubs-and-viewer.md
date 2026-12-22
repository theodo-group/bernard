# Demo: stubs answer the list, `demo:viewer` shows it

Goal: after `pnpm demo:replay --tracker jira|github|asana`, `pnpm demo:viewer` lists the stub's open issues without the replay's tracked ones.

Depends on: 01-tracker-open-port-and-adapters, 02-viewer-tracker-issues-action-and-api, 03-new-run-card-combobox

## Scope
- `demo/scripts/{github,jira,asana}-stub.mjs` and seeds (open issues in varied statuses, a closed issue and a pull request for GitHub).
- `demo/scripts/viewer.sh`, `demo/scripts/replay.sh`, new `demo/scripts/tracker-env.sh` shared setup.
- `packages/cli/test/demo/{github,jira,asana}-*.int.test.ts`.
- `demo/README.md` under _What it shows_.

## Acceptance criteria
1. Each stub's test calls the new read: open issues only, pull requests and closed issues absent, pagination, statuses/sections.
2. `replay.sh` keeps exporting the same variables (and unsetting `GITHUB_TRACKER_*`) through `tracker-env.sh`; existing stub tests pass.
3. `viewer.sh` starts the stub if needed and exports the tracker variables when the app's config has a tracker.
4. `demo/README.md` lists the feature and how to see it.
5. Without a tracker, `pnpm demo:viewer` behaves as before.

## Leaves out
Adapter and viewer code.
