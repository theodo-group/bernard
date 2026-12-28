# 05 - Demo: `pnpm demo:queue`

Graph: `ticket`
Depends on: 01-workspace-slots, 03-queued-state

## Goal

Show a queue with no Coder and no token: a feature of three independent tickets under a limit that makes one queue.

## Scope

- `demo/scripts/runs/queue.sh` and `queue.ts`: local runner, stub steps.
- `package.json`: the `demo:queue` script.
- `demo/README.md`: listed under _What it shows_.

## Acceptance criteria

- `pnpm demo:queue` prints one ticket `queued` in `bernard status`, then running, and exits 0 when all three tickets finish.
- It exits non-zero if more workspaces than the limit ever ran at once (checked by a test of the script's check against a recorded overrun).
- `demo/README.md` lists it.
- Existing behaviour kept: the other `demo:*` scripts are unchanged.

## Leaves out

Source changes outside `demo/`, docs of the setting.
