# Plan: let a human accept an ADR before the tickets are split (#81)

## Approach

Option B of the ticket: a detour in the `upstream` of this repo's `feature` pipeline, between `plan` and `tickets`, taken only when `plan` wrote a `Proposed` ADR. No change to the orchestrator: gates, `onChanges`, `exits`, `maxFailures` and failure-class routing exist already (ADR-0071). Everything lives in this repo's own overlay (`.factory/`) plus one core fragment.

```
plan ──→ proposed-adrs ── pass ──→ tickets
  ▲          │ fail `adr-proposed`
  │          ▼
  └─ changes ─ adr-review ── approve ──→ adr-sync ──synced──→ accept-adrs ──→ tickets
```

The ticket's macro-strategy sketch is adopted as written. Throwaway tests already ran it on a fake harness; the two untried cases (a plan that deletes the ADR file, a Coder workspace) are covered below.

## Files

### `.factory/pipelines.ts`

1. `feature.upstream` becomes the sketch of the ticket: `plan → proposed-adrs → (tickets | adr-review)`, `adr-review` a gate (`onPass: 'adr-sync'`, `onChanges: 'plan'`), `adr-sync` the core `sync` segment with `exits: { synced: 'accept-adrs' }`, `accept-adrs` a script step to `tickets`. `proposed-adrs` gets `maxFailures: 10`: each trip to the gate counts as a failure of the step (default budget 2 would park the feature on the third), and the ticket demands at least four change requests in a row to work.
2. Narrow the write scopes of `implement`, `apply-review`, `write` and `config` so `docs/adr/` is excluded but the rest of `docs/` is kept. A scope only adds paths, so `!docs/adr/**` cannot be used: list the folders of `docs/` one by one and the root files as `docs/*.md`: `docs/assets/**`, `docs/features/**`, `docs/glossary/**`, `docs/idr/**` (the `write` step updates IDRs; the folder does not exist yet in the tree, but the `idr` skill creates it), `docs/overlay/**`, `docs/recipes/**`, `docs/*.md`. `sources` (used by `implement` and `apply-review`) drops `docs/**` for that list. A shared `docsScope` constant avoids four copies.
3. The `docs-demo` graph description and the `config-evolution` description mention `docs/**`: reword them to "`docs/` but for `docs/adr/`" so the `tickets` skill still routes correctly.

Decision: `docs/features/**` stays writable by those steps as today (tickets and plans live there; `plan` and `tickets` steps are not scoped).

### `.factory/scripts/proposed-adrs.sh`

Runs after `plan`, as a script step on the feature branch.
1. The runner publishes the feature's own folder only, so the script first commits and pushes any change under `docs/adr/`, additions, edits and removals (`git add -A docs/adr`, commit `docs(adr): …` only when `git diff --cached --quiet` says there is something, then push the branch). A plan that deletes the ADR file (untried case) is handled by `git add -A`, which stages removals; the test covers it.
2. Look for a line starting with `Proposed · ` in `docs/adr/*.md` (the status line format of the `adr` template; the script greps with `grep -l '^Proposed · '`, verifying the exact prefix against `.factory/skills/adr/template.md` while implementing).
3. Found: write `{ "failureClass": "adr-proposed", "error": "<the files>" }` to `$BERNARD_HANDOFF_DIR/result.json` and exit 1. None: exit 0.

Same style as `int-tests.sh` (`set -euo pipefail`, JSON written with `printf`).

### `.factory/scripts/accept-adrs.sh`

Switches each `Proposed · ` line to `Accepted · ` with `sed -i` in the files of `docs/adr/` that hold one, commits and pushes. Nothing to switch (the human did it by hand, or `adr-sync` brought in an already accepted ADR): exit 0 without committing.

Both scripts are executable, and the script names are what `pipelines.ts` references (`script: 'proposed-adrs.sh'`), like `int-tests.sh`.

### Skills and slot (`.factory/`)

- `skills/plan/SKILL.md`: step on the ADR: when a decision deserves one, write it through the `adr` skill (so, as `Proposed`) in the same run; apply the request's `feedback` (what the gate's reviewer asked to change) to the plan and the ADR; when the feedback says the decision deserves no ADR, delete the ADR file and the plan's mentions of it, and say so in the plan.
- `skills/adr/SKILL.md`: § Status, `Proposed`: in a run, approving the `adr-review` gate is what accepts an ADR (`accept-adrs` switches it); outside a run a human switches it. Keep "never switch it yourself".
- `skills/write/SKILL.md`: update the IDRs through the `idr` skill, write no ADR (drop "ADRs" from the intro/description and step 2, drop the "a decision that reverses one is a new ADR through `adr`" clause), and return `blocked` naming the decision when it meets one that deserves an ADR.
- `skills/config/SKILL.md`: same `blocked` rule.
- `slots/context.sources.md`: the same rule for `implement` and `apply-review` (they render it): only `plan` writes an ADR; a decision that deserves one makes the step return `blocked` naming it. The `docs/adr/` bullet already says accepted ADRs are not edited.

### `core/fragments/ticket-sizing.md`

Remove ADRs from "Documentation such as ADR, docs/ and demo belong to a dedicated ticket" → "such as docs/, IDRs and demo". The only change that ships to projects. Check `core/README.md`/any lock or rendered copy (`pnpm sync:all` renders `.claude/`).

### Docs

- `CONTRIBUTING.md` § How a change lands: the ADR bullet says only `plan` writes one, it is `Proposed`, and in a run the `adr-review` gate accepts it (approve → `accept-adrs`); change request → `plan` again with the feedback; or rework by hand on the feature branch, push, approve. IDR bullet: written with the code or after, by the `docs-demo` graph.
- `docs/recipes/graphs.md`: a recipe for how an ADR is accepted in a run and for a gate that sends feedback back to an agent step (`onChanges`), with the `proposed-adrs`/`adr-review`/`adr-sync`/`accept-adrs` config, the `maxFailures` note and the plan-review one-liner from the ticket's Notes. Also update the existing "Restrict what a step may write" text if it cites `docs/**` for these steps.
- `CONTEXT.md`/glossary: no new term (the vocabulary of gate, upstream, segment exists); check `docs/glossary/pipeline.md` while writing in case a gate entry deserves a line on `onChanges` to an agent step.
- `README.md` of `demo/`: new line under _What it shows_.
- No ADR (the ticket says so: repo's own tooling, cheap to change); an IDR (`docs/idr/`) rule on the upstream/ADR flow is updated by the `docs-demo` ticket if an IDR of that subject exists, otherwise skipped.

### Demo

`demo/scripts/adr-review.sh` (+ `demo:adr-review` entry in `package.json`, a `config`/`ticket`-graph file), in the style of `docs-demo.sh`: `bernard pipeline --cwd` of the repo, fails unless the drawn `feature` upstream holds `proposed-adrs`, `adr-review`, `adr-sync` and `accept-adrs`, then runs the integration test of the detour on fakes. No Coder, no token. Listed in `demo/README.md` and in the `write` handoff's `demos`.

### Tests

- `packages/cli/test/adr-detour.int.test.ts` (integration, `cliProject` from `test/helpers/cli-project.ts`, `fakeSteps` for `bernard` on the `PATH` for `adr-sync`; the fake `claude` writes the ADR). It copies this repo's two scripts and the detour's config into the scratch project. Scenarios, titled by the criterion:
  - 2: plan writes no ADR → `tickets` runs with no gate wait.
  - 3: plan writes a `Proposed` ADR → run waits at `adr-review`; origin's feature branch holds the ADR; `tickets` has not run.
  - 4: approve (`bernard resume`) → origin's ADR reads `Accepted` before `tickets` runs.
  - 5: four change requests in a row → `plan` runs each time with the feedback, the gate asks again each time with the new ADR on origin (proves `maxFailures`).
  - 6: change request whose plan holds no `Proposed` ADR (both a status switched and the ADR file removed) → on to `tickets`, origin has no `Proposed`.
  - 7: ADR and plan pushed by hand while the gate waits → `adr-sync` takes them in, `tickets` reads them after approval.
- `packages/cli/test/feature-pipeline-config.test.ts` (loaded config, in the style of `docs-demo-graph.test.ts`): criterion 1 (config loads and `bernard pipeline` draws the detour: steps and edges) and criterion 8 (the scopes of `implement`, `apply-review`, `write`, `config` do not cover `docs/adr/x.md` but cover a file in each other folder and `docs/*.md`, tested with the same glob matcher the scope check uses).

Following `CONTRIBUTING.md` § Tests and `core/agents/review-tests.md`: each branch (found / none / nothing to switch / removal) gets a scenario of its own.

## Decisions

- Option B with the IDR half of D, as the ticket decided; no ADR.
- `docs/idr/**` is listed in the narrowed scopes although absent today: the `write` step must be able to create it.
- `proposed-adrs.sh` commits everything under `docs/adr/` (not only files of this run): the feature branch is a fresh checkout, so that is the plan's output.
- No orchestrator change; `onChanges` from a gate to an agent step already passes the reviewer's `feedback` in the request.

## Acceptance criteria

| # | Checked by |
|---|---|
| 1 | config test: loads and `bernard pipeline` output draws the detour; demo script repeats it |
| 2 | integration test, no-ADR scenario |
| 3 | integration test, waiting scenario (origin has the ADR, no `tickets` record) |
| 4 | integration test, approve scenario (origin has `Accepted` before `tickets`) |
| 5 | integration test, four change requests |
| 6 | integration test, plan drops the ADR (status change and file removal) |
| 7 | integration test, hand-pushed ADR and plan |
| 8 | config test on the scopes |

## Slicing hint for `tickets`

Config and scripts, the `.factory/` skills and slot, and the integration/config tests form one `ticket` graph ticket (they change `pipelines.ts` and sources; the skills, slot and core fragment are rendered by `pnpm sync:all`, which belongs to the same ticket). The demo script's `package.json` entry belongs to that ticket too. `CONTRIBUTING.md`, `docs/recipes/graphs.md` and the `demo/README.md` line are a `docs-demo` ticket depending on it. Order matters: the scopes narrowing lands in the first ticket, so the docs ticket does not touch `docs/adr/`.
