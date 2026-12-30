# 04 - The viewer shows queued tickets and queued launches

Graph: `viewer`
Depends on: 02-queued-launch, 03-queued-state

## Goal

The viewer shows a queued ticket apart from running and waiting, and holds its own queued launch.

## Scope

- `packages/viewer/**`: the `queued` state in ticket and run views; a queued launch in the runs list, held by the viewer process like its other launches, dropped with a message when the viewer closes.

## Acceptance criteria

- Rendering test: a queued ticket displays a queued badge with its place, distinct from running and waiting.
- A launch started from the viewer with no free slot appears queued and starts when a slot frees.
- Closing the viewer drops a queued launch and says so.
- A trace without `queued` still renders.
- Existing behaviour kept: running and waiting views and launches with a free slot are unchanged.

## Leaves out

CLI output, docs.
