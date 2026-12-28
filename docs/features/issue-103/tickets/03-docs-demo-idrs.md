# The demo, the docs and the IDRs follow: a dependent reads a report

Depends on: 01-config-load-endings, 02-no-stacking-and-reports

Graph: `ticket`

## Goal

Build the last step of the macro-strategy of ADR-0080: show a dependent that reads a report in the demo, replace the stacking in the guides and the glossary, and write the IDRs, once the code follows. The plan is `docs/features/issue-103/plan.md`, its section on prompts, demo, docs and IDRs. Documentation, the demo and the IDRs are one dedicated ticket.

## Scope

- Demo app: `demo/app/docs/features/expense-reports/plan.md` gains ticket 5, "Summary index" (a `storage` ticket that depends on spike ticket 4 and adds the index migration when the spike's report says it is needed).
- `demo/scripts/checks/dependency-reports.mjs` (new), run by `demo/scripts/replay.sh` for the `feature` pipeline after `endings.mjs`: fails unless ticket 5's first `step.start` request holds `reports: [{ ticket: '04', step: 'report', handoffDir }]`, ticket 5 started after 04's `DONE`, and its `baseBranch` is the feature's branch. `demo/scripts/checks/endings.mjs` expects `merge` and `report` for tickets and `ready-for-review` only for the downstream; `demo/scripts/checks/report.mjs` drops the stacked `api` branches paragraph.
- `demo/scripts/pipelines/dependency-reports.sh` (new) and the `demo:dependency-reports` script of `package.json`: no Coder and no token; `bernard pipeline` shows each graph's ending, and a config whose ticket graph ends on `ready-for-review` is refused with the message of ticket 1.
- `demo/README.md`: _Stacking_ gives way to a dependent that reads a report; a row under _Pipelines and prompts_ for `pnpm demo:dependency-reports`; the tree shows `05 (storage) implement → validate → merge` reading the report of 04; the replay's checks.
- Docs: `docs/overlay/pipeline.md` (the stacked-tickets `<details>`, the endings table, the default on `merge`, the `maintenance` note, the `per-ticket` rule), `docs/pipeline.md`, `docs/recipes/graphs.md` (and a recipe for a dependent reading `reports`), `docs/recipes/operate.md`, `docs/github.md`, `docs/overlay/steps.md` (the `reports` request field), `docs/observability.md`, `README.md`, `CONTEXT.md`, `docs/glossary/work-units.md` (_Stacked ticket_ goes; _Merge target_ loses the branch of the ticket it stacks on and gains the start of the dependents), and the pages of `packages/docs` that render these. Check by `git grep -i stack` in `docs/` (but `docs/adr/`), `demo/`, `README.md`, `CONTEXT.md` and `packages/docs`. ADR texts are not edited.
- IDRs, written with the `idr` skill, each citing ADR-0080: `docs/idr/steps-and-endings.md` replaces its rules on stacking with the six rules of the feature input (ending of a graph and of a feature; a dependent starts at `DONE` plus `landed`; it gets reports, not code; the downstream starts with the code of every `merge` ticket; an approved gate then `merge` lands, a gate that approves itself has no human; a `merge` that a push rule refuses blocks, and a retry passes once the team has merged on the forge), and its _Where it lives_ names `ending.ts` and `dependency-reports.ts`. `docs/idr/branches-and-pull-requests.md` does not exist yet (#52): its two rules (a ticket's branch starts from its merge target; its pull request targets it, none retargeted) wait for it, and are added in this ticket if it has merged by then.

## Acceptance criteria

1. `pnpm demo:dependency-reports` passes with no token: it lists each graph's ending and shows the refusal of a ticket graph ending on `ready-for-review`.
2. `pnpm demo:replay` passes its `endings.mjs` and `dependency-reports.mjs` checks for the `feature` pipeline: ticket 5 reads the report of 04 and starts from the feature's branch.
3. `pnpm demo:maintenance` still runs, with each ticket graph ending through `ticket-report--report`.
4. `git grep -i 'stack'` finds no rule of ticket stacking in `docs/` (but `docs/adr/`), `demo/`, `README.md`, `CONTEXT.md` and `packages/docs` (check in review); the glossary has no _Stacked ticket_ entry.
5. `steps-and-endings` carries the six rules and cites ADR-0080, and names no `stackOn`, stuck rule or stacked ticket; every file it names in _Where it lives_ exists (test or lint of the IDR links, `pnpm lint`).
6. `docs/idr/branches-and-pull-requests.md`: if it does not exist, nothing is added and the handoff says its rules wait.
7. Past runs stay readable: `pnpm demo:old-records` passes unchanged (ADR-0075).
8. `pnpm check` passes, with the docs links.

## Leaves out

- Any code of the config load or the orchestrator: tickets 1 and 2.
- Any ADR, and any edit of an existing ADR's text.
- Reading the merges on the forge (#12) and the IDR rules on hearing a merge.
