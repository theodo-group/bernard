# issue-30: an upstream graph that ends without delivery

Issue #30 (`theodo-group/bernard`). The ADR that made `tickets` mandatory is ADR-0071, "How upstream is written" (the issue says ADR-0068, which is about run sessions): it says "`DONE` is refused for now". ADR-0056 defines the three endings.

## Approach

An upstream step may route to `DONE`. `DONE` follows an ending exactly as in a ticket graph or the `downstream`. The feature machine then goes straight to its `done` state: no `tracking`, no `delivering`, no `downstream`. The rule: **a graph has a `tickets` step if and only if it reaches `DELIVER`, only `tickets` reaches it, and a graph without `tickets` must reach `DONE`.**

### 1. Contract (`packages/contracts`)

- `graph-problems.ts`: `terminal` becomes the set of terminals a graph may leave by (`DONE` for a segment, delivery graph and downstream, `DELIVER` and `DONE` for upstream), not a single `Terminal`. `isAllowedEdge` accepts `DONE` and `DELIVER` from `onPass`/`onExhausted` when listed; `refusedEdgeMessage` drops the "an upstream graph leaves by DELIVER, not by DONE" message. Keep "DELIVER leaves an upstream graph" for the other graphs. `loopProblems` stops on any terminal. `callProblems`/`wiredExitProblems` take the same set, so a segment exit may be wired to `DONE` in upstream.
- `declaredGraphProblems`: run `endingProblems(expanded)` whenever the graph can reach `DONE` (all graphs but segments, as today, plus upstream). `endingProblems` and `ending.ts` are not copied: upstream uses them as they are. A gate before `DONE`, a step that leads to `DONE` and is not an ending, and two different endings are refused with their step and path, as for tickets.
- `upstream-problems.ts`: `ticketsStepProblems` no longer demands the step. `ticketsProblems` gains the if-and-only-if rule: when `tickets` is absent, a graph with no step routing to `DONE` is refused with `an upstream with no "tickets" step must end the feature: a step reaches DONE` at `['upstream', 'steps']`; when `tickets` is present the existing checks stay, and a graph may also reach `DONE` elsewhere (a scope check with nothing to do). `deliverProblems` (only `tickets` reaches `DELIVER`) is unchanged. This requires a reachability test of `DONE` from the declared steps, done on `edgesOf` of the declared steps and, for a call, its `exits`.
- `pipeline.ts`: `DEFAULT_UPSTREAM` stays `tickets` alone. Add `deliversTickets(pipeline)` (the upstream has a `tickets` step), used by orchestrator, viewer and CLI. `DownstreamSchema` keeps its default; a pipeline whose upstream has no `tickets` simply never runs it. Decision: do not refuse a declared `downstream` there, since the loader cannot tell a declared downstream from the default and the check would add a rule the issue does not ask for. The downstream is still checked, and `bernard pipeline` and the viewer do not draw it.
- `core-pipelines.ts`: unchanged. Tests: `ending.test.ts`, `graph.test.ts`, `upstream-problems.test.ts`, `config-checks.test.ts`, `pipeline.test.ts`.

### 2. Orchestrator (`packages/orchestrator`)

- `feature.ts`: the upstream `route` maps `DONE` to `'done'` as `downstreamRoute` does, `DELIVER` to `tracking`. Build the downstream states and the `tracking`/`delivering` states only when `deliversTickets(pipeline)`; the parked node's step list drops what is not built. A graph without `tickets` has no `recording` option. The calls of `merge`/`ready-for-review`/`report` run in the feature's context as the downstream's do (they already run on the feature's branch); check that `onMerge`/`recordMerge` and the segment steps (`land`, `publish`) do not need a ticket, and give the upstream's `graphStates` the same options as the downstream's for these.
- `ticket-ref.ts`: `validTickets` unchanged (a `tickets` step exists only when the graph delivers).
- `describe.ts`: describe a graph that ends on `DONE`: the sentence "A feature goes through … then each ticket…" says the feature ends on its ending (merge, ready-for-review, report) when there is no `tickets` step; "`DELIVER` hands the tickets…" and the Downstream section are omitted; the `Feature` diagram is the machine's. `docs/pipeline.md` is regenerated (`bernard pipeline`).
- `status.ts`: `upstreamView` already returns `done` at `done`; `featureView.tickets` is `[]`, so `trackerEvents` gives `done` for the feature's issue (the existing `every` on an empty list). Add a test there, so the mapped done status of the tracker is covered.
- Tests: `packages/orchestrator/test/feature-run.test.ts` with an upstream ending on `report` (audit → audit-review gate → report → DONE) and one on `ready-for-review`: the machine ends in `done`, no `tracking`, no ticket actor, no downstream step run; `onPass: DONE` of a scope check in a graph that has `tickets` ends the feature with no tickets; `onExhausted: DONE` too. `status.test.ts` and `mermaid.test.ts` for the draw.

### 3. CLI, viewer, tracker

- `cli/src/status.ts:102`: a feature in `done` with no ticket reads DONE. Verify with a test whose view has `tickets: []`; fix any `tickets.every` that would read an empty list as "not started".
- `cli/src/trackers/mirror.ts`: no change expected (the event of the feature issue is `done`); a test in `mirror.test.ts` with a done view with no ticket.
- `cli/src/digest.ts:58` (`digestOver`) and `history.tickets` at `:164`: a feature record with no ticket must count as ended, not as stuck before its delivery; add a test with a record of such a run.
- `viewer/src/components/pipeline.tsx`, `feature-lane.tsx` and `viewer/src/run/derive.ts`: draw no `tickets` step and no `DELIVER` label when `!deliversTickets(pipeline)`; the feature lane ends on its ending. (There is no `viewer/server/run-steps.ts` today: grep the viewer for where steps are listed, and cover whichever file holds the `tickets` step.) Tests in `derive.test.ts`.
- `viewer/src/run/notify.ts:66` (`toastRunEnd`): the done toast reads "Feature terminée" with "Aucun ticket à livrer." when the run had no ticket, `Feature livrée` unchanged otherwise (`view.tickets.length === 0`). Pass the run's tickets into `toastRunEnd`.

### 4. Docs, ADR, demo

- New ADR "an upstream graph may end the feature" (next free number, `adr` skill) that amends ADR-0071 ("`DONE` is refused for now") rather than editing it: the accepted ADR is not edited. It records the reason (analysis-only pipelines), the if-and-only-if rule, and that `DONE` takes the downstream's ending check. Then the `idr` skill to update the rules of how the factory is built (the IDR folder is absent from this working copy: if it still is, skip it).
- `docs/overlay/pipeline.md`, `docs/overlay/steps.md`: the upstream graph that ends on `DONE`, the rule and the example of the issue. JSDoc of `pipeline-input.ts`: same, for `upstream`. `CONTEXT.md` and `docs/glossary/pipeline.md`: `DONE` of an upstream is an ending of the feature; the `tickets` step is optional.
- `packages/docs/diagrams/sources/feature-run.ts:6`: "The downstream of the feature ends in one pull request" becomes "A feature with tickets ends in one pull request (an upstream that ends the feature has none)", and regenerate the diagram. README line on "every pipeline ends in a delivery" if one exists.
- `docs/pipeline.md`: regenerated.
- Demo: add an `audit` pipeline in `demo/app/.factory/pipelines.ts`, `audit` → `audit-review` gate → `report` → `DONE`, and `demo/scripts/analysis-only.sh` (`pnpm demo:analysis-only`): draws the pipeline with `bernard pipeline --cwd demo/app --pipeline audit`, runs the loader test that refuses an upstream with no `tickets` and no `DONE`, and the orchestrator feature-run test that ends on `report` and on `ready-for-review`, with no Coder or token. Listed under _What it shows_ in `demo/README.md`.

## Decisions

- ADR reference: the issue names ADR-0068 but ADR-0071 holds the rule; the new ADR amends 0071 and, as the issue asks, the amendment notes ADR-0068's number.
- A graph that has `tickets` may also reach `DONE` (issue: "in a graph with or without `tickets`").
- `done` skips tracking: a feature with no `tickets` creates no ticket issues; the feature's issue still moves to done through `trackerEvents`.
- Declared `downstream` with no `tickets` is ignored, not refused (see 1).
- `report` ending leaves the branch unmerged on the remote and `ready-for-review` opens the feature's pull request: both are the segments' own behaviour on the feature's branch, as in the downstream. A feature-context test checks this with fakes.

## Acceptance criteria

| Criterion | Checked by |
| --- | --- |
| `DONE` allowed from any upstream step, with or without `tickets`; `DONE` follows an ending; anything else refused | `graph.test.ts`, `ending.test.ts`, `config-checks.test.ts`: each refusal names the step and path |
| `DONE` ends the feature: `done`, no tickets, no tracking, no downstream; the three endings | orchestrator `feature-run.test.ts` with `report` and `ready-for-review` upstreams (and `merge`) |
| `tickets` optional, if-and-only-if rule | `upstream-problems.test.ts`, `pipeline.test.ts` |
| `bernard status` DONE | `status.test.ts` (cli) and the orchestrator's `featureView` test |
| tracker done status | `mirror.test.ts` |
| digest | `digest.test.ts` |
| viewer draws no `tickets`; toast | viewer `derive.test.ts`, `notify` test |
| Docs: pipeline.md regenerated, overlay, JSDoc, diagram, ADR | `pnpm check` (docs generated-check) and review |
| Demo | `pnpm demo:analysis-only`, listed in `demo/README.md` |
| Whole | `pnpm check` |
