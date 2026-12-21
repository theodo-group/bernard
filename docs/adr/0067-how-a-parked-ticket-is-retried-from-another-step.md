# How a parked ticket is retried from another step

Accepted · 2026-11-30

## Context

A parked ticket, out of failures in `BLOCK` or left `failed` or `blocked` by a step, waits on a human `retry`, which runs again the step where it was parked (ADR-0015, ADR-0020, ADR-0049). When the step that should run is another one, such as `apply-review` after `pull-request` was parked because `code-review` ran out of tries, the human has no way to say so: the only options are to retry the wrong step or to restart the feature, which makes the ticket's work again.

## Criteria

1. **The work is kept**: the ticket's branch and working tree stay as the parked step left them.
2. **A replay gives the same run**: the choice is a line of the record, taken by the machine as it was live (ADR-0020).
3. **The step starts with what it needs**: it gets the failure that was routed to it, and a failure of another route is not taken for its own.
4. **A parked ticket only**: a running step, a gate and answers to give keep their own events.
5. **Simple to operate**: one flag, one button, the same refusals as `--retry`.

## Options

- **Restart the feature, or the ticket afresh.** The branch and its work are made again (1 🔴), and nothing in the record says why (2 🟠).
- **A new human event, `retry-from`.** A second event next to `retry` repeats its refusals, its replay and its viewer actions, and the two drift apart (5 🟠), though it keeps the replay (2) and the work (1).
- **`retry` carries an optional `from`.** Without it nothing changes. With it the machine leaves where the ticket is parked and enters a run step of the graph, in the same branch, with the latest failure routed to it, and refills the failure budgets (1, 2, 3). Only a parked ticket takes it (4), through `--retry --from` and a dropdown of *Relancer* (5).
- **Let the human choose the failure forwarded.** A flag more to read and type, for a choice the routes already make (5 🟠, 3).

## Comparison

| Option | 1. Work kept | 2. Same replay | 3. Needed failure | 4. Parked only | 5. Simple |
| --- | --- | --- | --- | --- | --- |
| Restart | 🔴 | 🟠 | 🟢 | 🟢 | 🟠 |
| `retry-from` event | 🟢 | 🟢 | 🟢 | 🟢 | 🟠 |
| `retry` with `from` | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 |
| Choose the failure | 🟢 | 🟢 | 🟢 | 🟢 | 🟠 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

`retry` carries an optional `from`. It amends ADR-0015 and ADR-0020.

- **The event.** `{ type: 'retry', from?: StepId }`, recorded as a `retry` line with `from`. The replay takes the event the live run took.
- **The targets.** The run steps of the ticket's graph at its top level: skill, command and parallel steps. A parallel step runs again as a new entry, all its lanes included. Gates, and the steps inside a lane, are not targets.
- **The machine.** `BLOCK` and the `failed` and `blocked` states of a step take the event, and enter `from` with the history kept, so its next attempt is `#n+1`. `blocked` is cleared and the crashes are reset.
- **The failure.** The step's `failures` holds the latest `failed` attempt of a step whose `onFail` routes to it, the implicit route to itself included and `onExhausted` edges excluded, with its `exhausted` mark dropped, since the human chose to rerun. When none exists, `failures` is empty.
- **The budgets.** The failure budgets of the parked step and of `from` are refilled.
- **The refusal.** `bernard status` lists the targets of a ticket waiting on a retry as `waiting.from`. `--from` needs `--retry` and `--ticket`, and is refused for any other wait and for a step outside the list, with the steps there are.
- **The viewer.** *Relancer* gains a dropdown of `waiting.from`: the button alone sends `retry`, an item sends `retry` with its `from`.

## Consequences

- Amends ADR-0015: `BLOCK` also leaves for a step the human names, and the budget of that step is refilled.
- Amends ADR-0020: the `retry` line carries `from`.
- The human cannot pick which failure is forwarded: the routes decide.
- A feature's own steps take no `--from`; retrying a feature from an upstream step is `bernard run <feature> --fresh`.
- The branch is never reset: a step entered this way sees the files the parked ticket holds.
