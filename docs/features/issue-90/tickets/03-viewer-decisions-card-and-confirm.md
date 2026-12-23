# Viewer: the decisions card and confirming all choices

Graph: `viewer`
Depends on: 01-decisions-contract-and-kept-path

## Goal

The viewer lists every decision of a run, and a waiting step offers one action to confirm all choices.

## Scope

- `packages/viewer/src/routes/features.$feature.index.tsx` (`DecisionsCard`, title "Décisions", French empty text) and the files it uses under `packages/viewer/src/run/` (`derive`, `waits`, `work`) and their tests.
- `packages/viewer/src/components/wait-dialogs.tsx`, `src/interventions.ts`, `shared/actions.ts`: the answers dialog shows each decision with its choice preselected, its options as radio choices plus a free text, a "Confirm all" button sending the keep-all event, and the answers when one is changed.
- `fixtures/viewer-run/`: keep the existing runs with `openQuestions`; add one run recording decisions (taken alone, confirmed, changed, and a gate's auto-approval); `packages/viewer/screenshots/fixture-server.ts` if it needs the new run.

## Acceptance criteria

1. The card lists every decision of the run grouped by ticket, step and attempt, with the gates' auto-approvals (`derive.test.ts`, viewer test on the fixture run).
2. Each decision shows a badge: *Taken alone*, *Confirmed* or *Changed*, the latter with the human's answer beside the agent's choice.
3. A waiting step shows its decisions; "Confirm all" sends the keep-all event once, and changing one decision and submitting sends the answers (`waits.test.ts`, dialog test).
4. A run recorded with `openQuestions` still renders its questions, marked *Asked*, with no choice and no error (`fixtures/viewer-run/20261103-141000`).
5. A run with no decision shows the empty text; the card no longer says "Aucune" on a run whose plan logged decisions.
6. Existing behaviour kept: the other cards, waits on gates and the answer to a blocked step render and act as before.

## Leaves out

The CLI and orchestrator behaviour (01), docs screenshots refresh by the demo scripts.
