# 02 — Demo of the incremental run mirror

Graph: `ticket`
Depends on: 01-incremental-run-mirror (ids: `01`)

## Goal

`pnpm demo:run-mirror` shows the scenarios of ticket 01 without Coder or a token, as `pnpm demo:coder-timeouts` does for its own.

## Scope

- `demo/scripts/run-mirror.sh` (new, modelled on `demo/scripts/coder-timeouts.sh`): runs the mirror scenarios of `packages/cli/test/coder/run-mirror.int.test.ts` by a filter on their `describe` title.
- `package.json`: the `demo:run-mirror` script.
- `demo/README.md`: a bullet under _What it shows_ and a line in its list of commands.

## Acceptance criteria

1. `pnpm demo:run-mirror` exits 0 and runs the second-pass-sends-only-the-changed-file, folder-time, failed-pass and failing-`find` scenarios, and no other test.
2. The script needs neither Coder nor a token and sources `demo/scripts/env.sh` like its siblings.
3. `demo/README.md` lists it under _What it shows_ and in the commands.
4. Existing demo scripts and their README entries stay unchanged.

## Leaves out

- Any change to the mirror or its tests (ticket 01).
