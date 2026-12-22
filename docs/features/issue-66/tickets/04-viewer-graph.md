# 4. The `viewer` graph and the `ui-review` skill

Graph: `ticket`. Depends on: 01-shoot-declared-shots, 02-screenshots-script, 03-core-screenshots-slot-and-apply-review.

## Goal
Add the `viewer` graph to the `feature` pipeline of this repo, with its UI review lane, its handoffs and its screenshots step (plan, "Files and modules").

## Scope
- `.factory/pipelines.ts`: the `viewer` graph (`implement`, `validate`, `review` with `parallel: ['code-review', 'ui-review']`, `onPass: 'screenshots'`, `onFail: 'apply-review'`, `apply-review`, `screenshots` script step with `timeout: '10m'`, `merge`) and its `description` sending tickets that change what the viewer shows to it, others to `ticket`; the `ticket` description narrowed to what is left; scopes `code-review: ['tmp/factory/**', 'packages/docs/.vitepress/.temp/**']` and `'ui-review': ['tmp/ui-review/**']`; handoffs `implement: { shots }`, `'ui-review': { shots, screenshots, findings }`, `'apply-review': { uiFindingsFrom, uiVerdicts }`.
- `.factory/skills/ui-review/SKILL.md`: the steps and criteria of the plan, starting from the rules of `packages/viewer/README.md`: a state is never told by color alone, only `transform` and `opacity` animate, `prefers-reduced-motion` is honored.
- `.factory/slots/feature.screenshots.md`: the paragraph of the pull request description showing the screenshots of `assets/<feature>`.
- The rendered `.claude/**` (by `bernard sync`) and every other file `git grep` finds naming the `ticket` graph's old description or `code-review`'s scope.

## Acceptance criteria
1. `pnpm check:sync` loads the config: lane scopes do not overlap, handoffs and the `screenshots` script are accepted.
2. `bernard pipeline --cwd .` draws `code-review` and `ui-review` as lanes of one `review` state, followed by `screenshots` (test or snapshot on the loaded config).
3. A test loads this repo's `.factory/pipelines.ts`: the `viewer` graph exists; a sample shot from ticket 01 parses with the `implement` handoff's `shots` schema.
4. The `ui-review` handoff and the `apply-review` extra fields are accepted by the handoff check; a failed `ui-review` routes to `apply-review`.
5. The skill names the three README rules, a changed page with no shot being a finding, and a state the fixture lacks being a finding that adds it to `fixtures/viewer-run/`.
6. `.claude/skills/prepare/SKILL.md` renders the `feature.screenshots` slot.
7. The `ticket`, `config-evolution` and `docs-demo` graphs are unchanged except the `ticket` description and `code-review` scope; existing config tests pass.

## Out of scope
Docs and demo (ticket 5). The hand run on a real viewer change in a Coder workspace (it is the first `viewer` ticket: CI has no Chromium).
