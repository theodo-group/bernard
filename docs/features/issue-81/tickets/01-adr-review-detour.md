# The ADR review detour in the `feature` pipeline

Graph: `ticket`.
Depends on: none.

## Goal

A feature whose plan writes a `Proposed` ADR waits for a human at an `adr-review` gate before `tickets` runs; the ADR is accepted by approving the gate, and only `plan` writes an ADR.

## Scope

- `.factory/pipelines.ts`: `feature.upstream` becomes `plan → proposed-adrs → (tickets | adr-review)`; `adr-review` is a gate (`onPass: 'adr-sync'`, `onChanges: 'plan'`), `adr-sync` the `sync` segment with `exits: { synced: 'accept-adrs' }`, `accept-adrs` a script step to `tickets`; `proposed-adrs` has `onFail: { 'adr-proposed': 'adr-review' }` and `maxFailures: 10`. The write scopes of `implement`, `apply-review`, `write` and `config` (and `sources`) list the folders of `docs/` one by one (`docs/assets/**`, `docs/features/**`, `docs/glossary/**`, `docs/idr/**`, `docs/overlay/**`, `docs/recipes/**`) and `docs/*.md`, through a shared constant, so none covers `docs/adr/`. The descriptions of the `docs-demo` and `config-evolution` graphs say "`docs/` but for `docs/adr/`".
- `.factory/scripts/proposed-adrs.sh` (executable): commits and pushes any change under `docs/adr/` (additions, edits, removals), then looks for a line starting with `Proposed · `; when found writes `{ "failureClass": "adr-proposed", "error": "<the files>" }` to `$BERNARD_HANDOFF_DIR/result.json` and exits 1, otherwise exits 0.
- `.factory/scripts/accept-adrs.sh` (executable): switches each `Proposed · ` line to `Accepted · `, commits and pushes; with nothing to switch it exits 0 without committing.
- `.factory/skills/plan/SKILL.md`: write the ADR through the `adr` skill, apply the request's `feedback` to the plan and the ADR, delete the ADR and its mentions when the feedback says the decision deserves none.
- `.factory/skills/adr/SKILL.md`: in a run, approving the `adr-review` gate accepts an ADR; keep "never switch it yourself".
- `.factory/skills/write/SKILL.md`: update the IDRs through the `idr` skill, write no ADR, return `blocked` naming a decision that deserves one.
- `.factory/skills/config/SKILL.md`: return `blocked` naming a decision that deserves an ADR.
- `.factory/slots/context.sources.md`: the same rule for `implement` and `apply-review`.
- `core/fragments/ticket-sizing.md`: "Documentation such as ADR, docs/ and demo" becomes "such as docs/, IDRs and demo". Every rendered copy `git grep "Documentation such as ADR"` finds (`.claude/skills/tickets/SKILL.md`, `demo/app/.claude/skills/tickets/SKILL.md`, `fixtures/**/tickets/SKILL.md`) and the rest of the rendered files are regenerated with `pnpm sync:all`.
- `packages/cli/test/adr-detour.int.test.ts`: integration test driving `bernard run` and `bernard resume` with `cliProject` and `fakeSteps` from `packages/cli/test/helpers/`, with this repo's two scripts and the fake `claude` writing the ADR.
- `packages/cli/test/feature-pipeline-config.test.ts`: test of the loaded config. `packages/cli/test/docs-demo-graph.test.ts` is updated if it asserts the old `docs/**` scope.
- `demo/scripts/adr-review.sh` (executable) and its `demo:adr-review` entry in `package.json`: runs `bernard pipeline --cwd .`, fails unless the `feature` upstream draws `proposed-adrs`, `adr-review`, `adr-sync` and `accept-adrs`, then runs the integration test of the detour on fakes (no Coder, no token). It `set -e`s and has no test of its own.

## Acceptance criteria

1. The config loads and the output of `bernard pipeline` draws the detour: `proposed-adrs`, `adr-review`, `adr-sync`, `accept-adrs`, and their edges (config test).
2. A plan that writes no ADR goes from `plan` to `tickets` with no gate wait (integration test).
3. A plan that writes a `Proposed` ADR waits at `adr-review`, the ADR is on the feature branch on origin, and `tickets` has not run (integration test).
4. After `bernard resume` approves, the ADR reads `Accepted` on the feature branch on origin before `tickets` runs (integration test).
5. Four change requests in a row each run `plan` again with the feedback, and the gate asks again each time with the new ADR on origin (integration test).
6. After a change request, a plan that no longer holds a `Proposed` ADR goes on to `tickets` and origin has no `Proposed` one, both when the status was switched and when the ADR file was removed (integration test).
7. An ADR and a plan pushed by hand while the gate waits are the ones `tickets` reads once approved (integration test).
8. The scopes of `implement`, `apply-review`, `write` and `config` do not match `docs/adr/x.md` and match a file in each other folder of `docs/` and a `docs/*.md` file (config test, with the glob matcher the scope check uses).
9. `proposed-adrs.sh` and `accept-adrs.sh` each pass when there is nothing to do (no change under `docs/adr/` / nothing `Proposed`), checked by the integration test.
10. `pnpm demo:adr-review` exits 0 on the repo, and non-zero when the drawing lacks one of the four steps; every other demo script in `demo/scripts/` still passes.
11. The rendered `tickets` skill no longer lists ADR among the documentation of the docs ticket, and `pnpm check:sync`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm check:consumers` and `pnpm check:docs` pass.
12. Existing behaviour kept: the `docs-demo` graph test, the `int-tests.sh` pipeline steps and the `feature` pipeline's downstream are unchanged; the steps still write `docs/features/**`, `docs/recipes/**` and `docs/idr/**`.

## Out of scope

`CONTRIBUTING.md`, `docs/recipes/graphs.md` and the `demo/README.md` entry (ticket 02); a gate on every plan; a gate in the downstream; pinging the human (#5); any orchestrator change; an ADR (the decision is cheap to change).
