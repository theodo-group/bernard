# Plan: a `viewer` graph for tickets that change the viewer

Source: issue #66, blocked by #45 (merged: the `docs-demo` graph, its parallel `review` step). Branch `feat/issue-66`.

## Approach

Add a `viewer` ticket graph to the `feature` pipeline of `.factory/pipelines.ts`. It is the `ticket` graph with a second review lane that looks at the page:

```
implement ──▶ validate ──▶ review ─┬─ code-review  scope: tmp/factory/**
    ▲             ▲                └─ ui-review    scope: tmp/ui-review/**
    └── onFail ───┘                     │ onFail          │ onPass
                    apply-review ◀──────┘                 ▼
                         └──▶ review          screenshots ──▶ merge ──▶ DONE
                                              (script: push to assets/<feature>)
```

```ts
viewer: {
  description: '...',
  steps: {
    implement: { onPass: 'validate', model: 'deep' },
    validate: { onPass: 'review', onFail: 'implement' },
    review: { parallel: ['code-review', 'ui-review'], onPass: 'screenshots', onFail: 'apply-review' },
    'code-review': { model: 'deep' },
    'ui-review': { model: 'deep' },
    'apply-review': { onPass: 'review' },
    screenshots: { script: 'screenshots', onPass: 'merge', timeout: '10m' },
    merge: { segment: 'merge', exits: { merged: 'DONE' } },
  },
}
```

What the parallel step gives for free (ADR-0066, as `docs-demo` uses it): the lanes run at once, every lane runs to its end, the first failed lane in `parallel` order picks the route, and `apply-review` gets the `failures` of every failed lane. A step that is a lane takes no `onPass`/`onFail`.

## Decisions on the open questions of the ticket

1. **Can core `implement` answer an overlay handoff through `handoff:`? Partly, so no new skill and no `handoff:` field.** A handoff the overlay *names* replaces the core's schema (`seed: { skill: 'implement', handoff: 'db-migration' }` answers with `{ migrations }` only, with no `criteria`), and `handoffs` is keyed by handoff name, shared by every graph. What works is the other form: `handoffs.implement: { shots }` *adds* a field to the core `implement` handoff (`handoffProblems` allows it, refuses a redeclared field). The skill is unchanged: the session is constrained by the schema, and the field's `.describe()` tells it what to put. Consequence: the `ticket` graph's `implement` hands `shots` too, `[]`. Accepted: a second step name plus a replaced schema would lose the criteria the code review and the apply-review read.
2. **`shots` is declarative, since a handoff holds JSON and `shoot.ts` takes functions.** `before` becomes a list of actions on the page, not code: `before?: ({ click: Locator } | { waitFor: Locator })[]`, `Locator = { role, name }` (`page.getByRole`). The existing doc shots' `before` functions stay in `shoot.ts`: `Shot` keeps its function form internally, and the JSON form is converted to it. `path` is renamed `route` (the ticket's wording; no shim, per CLAUDE.md), and a route may hold `{run}` and `{feature}`, the ids of the fixture's run, which the ticket cannot know.
3. **`apply-review` takes the findings of both lanes.** Its core handoff has one `findingsFrom`, and its skill names only `code-review`. Decision: `handoffs['apply-review']` adds `uiFindingsFrom: string | null` and `uiVerdicts: [{ finding, verdict: 'fixed' | 'contested' (+ proof) }]`, and a sentence is added to the core `apply-review` skill: when the failures hold another lane's handoff, answer its findings in the fields the handoff adds beside `findingsFrom`, if it has any. (`ui-review`'s findings are not `ReviewFinding`s: no `file`/`line`/`category`, they name a shot.) Both fields are empty in the `ticket` graph, like `shots`.
4. **An exhausted `review` blocks** (no `onExhausted`, the default `BLOCK`), as in `docs-demo`: the `ticket` graph merges with findings left, but here the `screenshots` step has no passing review to push, and a page nobody approved must not reach the pull request unnoticed.
5. **The scope of `code-review` is `tmp/factory/**`.** The ticket says `tmp/code-review/**`, but the skill writes its bundle and reports under `{{paths.scratch}}/review/`, which this repo sets to `tmp/factory`. The scopes are keyed by step name and shared by every graph, so the `ticket` graph's `code-review` narrows too: it wrote nothing else (`tmp/**` was only there to hold the scratch). `packages/docs/.vitepress/.temp/**` stays, since the review may run the docs build through `validate`'s checks. `ui-review` gets `tmp/ui-review/**`. The load refuses overlapping lanes, so `pnpm check:sync` proves they do not overlap.
6. **The slot of `prepare` does not exist any more.** #45 removed `feature.paragraphs` (commit 32b9950) in favour of a line of the template. Decision: add one slot, `feature.screenshots`, to the core `prepare` skill, in the `featureSection` bullets, after the paragraphs of the template and before the drafted issues, default "Add no paragraph". It is a slot and not a template line because only a project with a graph that produces images has any. Not the old name, so it does not read as a revert of #45.
7. **One folder per ticket on `assets/<feature>`.** Several tickets of a feature may push; the branch holds `<ticket>/<shot>.png`, the files of a ticket replaced whole by each push. The branch is orphan, written through a temp clone, never a checkout of the working copy.

## Files and modules

### `.factory/pipelines.ts`

- **`viewer` graph** in `delivery.graphs`, as above. Its `description`: "A change to what the viewer shows: `packages/viewer/**` pages, components and styles whose result a person sees. Its review opens the changed pages and judges their screenshots, and its pull request description shows them. A change that touches only the viewer's API, tests or types, with no visible effect, and everything else, goes through `ticket`."
- **`ticket` description** narrowed: "A change to source or tests that does not change what the viewer shows, with the docs and demo that go with it."
- **Scopes**: `code-review: ['tmp/factory/**', 'packages/docs/.vitepress/.temp/**']`, `'ui-review': ['tmp/ui-review/**']`, `screenshots`: none (it writes in a temp dir outside the working copy).
- **Handoffs**:
  - `implement: { shots }`: `z.array(z.strictObject({ name: kebab, route, ready: z.array(z.string().min(1)), before: z.array(...).optional() })).describe('The pages the ticket changed, one shot each, in the shape of packages/viewer/screenshots/shoot.ts. Empty when no page of the viewer changed.')`. The name is the PNG's file name, so it is restricted to `[a-z0-9-]+`.
  - `'ui-review'`: `shots: string[]` (the names it judged), `screenshots: string[]` (the paths of the PNGs it judged, under `tmp/ui-review/`), `findings: [{ shot, severity: 'blocking' | 'major' | 'minor' | 'nit', criterion, summary, evidence }]`. `shot` is the shot's `name`, or for a changed page with no shot the route of that page. `[]` when it passes. A `blocking` or `major` finding fails the lane; `minor` and `nit` stay in the record.
  - `'apply-review'`: the two fields of decision 3.

### `.factory/skills/ui-review/SKILL.md`

`disable-model-invocation: true`, read-only except `tmp/ui-review/`. Steps:

1. Read the ticket, `packages/viewer/README.md`, the diff of the ticket (`git diff $(git merge-base origin/<baseBranch> HEAD)` and untracked files), and the latest `implement-<n>` handoff next to its `handoffDir`: its `shots`.
2. List the pages the diff changes: routes in `packages/viewer/src/`, and the components each renders. A changed page with no shot is a finding (`shot` = its route).
3. `pnpm --filter @bernard/viewer build`, write `shots` to `tmp/ui-review/shots.json`, empty `tmp/ui-review/*.png`, then `node packages/viewer/screenshots/shoot.ts --shots tmp/ui-review/shots.json --out tmp/ui-review/` on `fixtures/viewer-run/`. A state the fixture lacks is not worked around: it is a finding asking the ticket to add it to the fixture (`fixtures/viewer-run/`). A shoot that exits non-zero is `failed` with `shoot-failed` and its message.
4. Read each PNG and judge it. Criteria, starting from `packages/viewer/README.md`:
   - a state is never told by a color alone: a shape, a label or an icon too (README § Bernard);
   - only `transform` and `opacity` animate: read the CSS and the Tailwind classes of the diff for `transition`/`animation` on other properties;
   - `prefers-reduced-motion` is honored: a new animation holds still under it (the shots themselves run with `reducedMotion: 'reduce'`, so motion shows in the CSS, not the PNG);
   - the page reads: nothing cut off, overlapping or empty; text is legible against its background; the state the ticket claims is the one on the shot;
   - it fits the rest of the viewer (HeroUI components, Tailwind tokens, no hard-coded color the theme has a token for).
5. Hand off `shots`, `screenshots` and `findings`. `failed` with `ui-findings` when a finding is `blocking` or `major`; `passed` otherwise. It changes no file outside `tmp/ui-review/`.

### `packages/viewer/screenshots/shoot.ts`

- `Shot.path` → `route`; the doc shots keep their functions.
- A `--shots <file>` flag: a JSON array of the declared shots, converted to `Shot`s (route templated with `{run}`/`{feature}`, `before` actions mapped to Playwright calls, then a wait for `document.getAnimations().length === 0`, as the doc shots do by hand). An invalid file or an unknown action fails with a message, exit non-zero. Without it, the doc shots, as today. `--dry-run` and `--out` unchanged.
- A Zod schema for the declared shots, exported from the viewer's screenshots folder. `.factory/pipelines.ts` cannot import it (the overlay does not import the viewer), so the handoff schema is written there too, and a test keeps the two in step by parsing a sample shot with both.
- `packages/viewer/README.md` § Screenshots: the flag, and the JSON shape.

### `.factory/scripts/screenshots`

Executable `#!/usr/bin/env node`, plain JavaScript, in the style of `verify` (an exported `screenshots({ env, run, ... })` with the entry point at the bottom), `.factory/package.json` being `"type": "module"`.

1. Read `BERNARD_REQUEST` (`feature`, `ticket`, `handoffDir`) and `BERNARD_HANDOFF_DIR`.
2. Find the last passing review: the `ui-review-<n>` directory next to `handoffDir` with the highest `n`, its `handoff.json`. The step only runs once `review` passed, so the highest attempt is the passing one, and `tmp/ui-review/` still holds its PNGs. A missing or invalid handoff, or a `screenshots` path that does not exist, is a result `failed`, class `screenshots-missing`, never a crash. An empty `screenshots` is a pass that pushes nothing (the ticket changed no page).
3. Fetch `assets/<feature>` from `origin` into a temp clone (`git init` + `git fetch --depth 1`, orphan when absent), replace the folder `<ticket>/` with the PNGs, commit `chore(assets): screenshots of <ticket> of <feature>` and `git push origin HEAD:refs/heads/assets/<feature>`. A rejected push (two tickets pushing at once) refetches and redoes the replace once; a second rejection fails `push-rejected`.
4. Write `result.json` to `BERNARD_HANDOFF_DIR`: `{ handoff: { branch, folder, files: [...] } }` and, on failure, `{ failureClass, error }`. The step has no handoff schema: `handoffs` has no entry for a script step.
5. `timeout: '10m'` on the step. Routes `onFail`: the default `BLOCK`, since a retry of the same push without change is useless.

### `.factory/slots/feature.screenshots.md`

The paragraph for the feature's pull request: for each ticket of the feature that went through `viewer`, list `git ls-tree -r --name-only origin/assets/<feature>` (after `git fetch origin assets/<feature>`), and add `**Screenshots:**` then one sub-line per ticket, `` `<ticket>` `` and its images as `![<shot>](https://github.com/theodo-group/bernard/blob/assets/<feature>/<ticket>/<shot>.png?raw=true)`. Leave it out when the branch does not exist. Use the repo's own name through `{{...}}` only if a template variable for it exists; otherwise the literal `theodo-group/bernard`, since the slot is this repo's.

### Core

- `core/skills/prepare/SKILL.md`: the `feature.screenshots` slot bullet; `core/skills/apply-review/SKILL.md`: the sentence of decision 3.
- `core/README.md` slot table and `docs/overlay/skills.md`: a row for `feature.screenshots`.
- `bernard sync` re-renders `.claude/`, the demo app, the fixtures and the starters, with their `factory.lock.json`: the changed files are generated, never edited by hand (`pnpm check:sync`).

### Docs

- `docs/github.md`: the `assets/` branches line becomes ``- `assets/<feature>`: the screenshots of the viewer's tickets, `<ticket>/<shot>.png`, which the feature's pull request description shows. Pushed by the `screenshots` step of the `viewer` graph (`.factory/scripts/screenshots`) after a passing UI review. ``; `assets/pr-<n>` is gone, nothing else mentions it (`grep -rn "assets/pr-" docs README.md CONTRIBUTING.md packages` to settle).
- `docs/recipes/graphs.md`: a section on the `viewer` graph next to `docs-demo` (the lanes, why a UI review, the price: an exhausted review blocks and `code-review` no longer merges on exhaustion), and the shape of `shots`.
- `docs/overlay/steps.md` §handoffs: nothing changes; the recipe links to it.

### Demo

`demo/scripts/viewer-graph.sh`, `pnpm demo:viewer-graph`, listed under _What it shows_ in `demo/README.md`: prints the two descriptions, draws the graph with `bernard pipeline --cwd .` and fails unless `code-review` and `ui-review` are lanes of one `review` state and `screenshots` follows it, then runs the integration test of the `screenshots` script on a bare local `origin` (without Chromium, Coder or a token), as `docs-demo.sh` does for `verify`.

## Tests

- `packages/cli/test/screenshots-script.int.test.ts` (as `verify-script.int.test.ts`): real git on a bare `origin`: first push creates `assets/<feature>` with `<ticket>/…png`; a second ticket keeps the first's folder; a rerun of the same ticket replaces its folder whole and drops a stale file; an empty `screenshots` pushes nothing; a missing PNG is `failed`; a stale lower `ui-review-<n>` is ignored; a rejected push is retried once.
- `packages/viewer/test/shots.test.ts`: the declared-shots parser: route templating, `before` actions, rejection of an unknown action or a bad `name`; the sample shot parses with the handoff schema of `pipelines.ts` too. `shoot.ts` itself needs Chromium and keeps its dry-run check in CI (`.github/workflows/screenshots.yml`), which still passes with `route`.
- A config test (or the existing `core-handoffs`/`config` tests) loads this repo's `.factory/pipelines.ts`: the lanes' scopes do not overlap, the handoffs are accepted.

## Acceptance criteria

1. **A `viewer` graph, and the `description`s**: `pnpm check:sync` loads the config (overlap, handoff and script checks), and `bernard pipeline --cwd .` draws the graph with `code-review` and `ui-review` as lanes of `review`; `demo/scripts/viewer-graph.sh` asserts it. The two descriptions are read by the `tickets` step from its request (ADR-0065): checked by reading `docs/features/*/` of the next feature, and by `pnpm demo:docs-demo`-style grep of both descriptions in the demo.
2. **UI review opens the pages and judges screenshots; findings go to the code writer**: the skill's text, the `ui-review` handoff, and the route `onFail: 'apply-review'` (draw). The review itself needs Chromium, and CI's `integration` job has none: it is tried by hand, in a Coder workspace, on a real viewer change (a one-line visual change to a viewer page, one missing shot, one color-only state), and the run's record is cited in the pull request.
3. **The pull request description shows the screenshots**: the `feature.screenshots` slot, rendered in `.claude/skills/prepare/SKILL.md` (checked by `pnpm check:sync` and a grep in the demo); the real image links by the hand run above.
4. **`.factory/skills/ui-review/` with the criteria**: the three README rules named in the skill, by the proofread of the pull request.
5. **Handoffs**: `shots` on `implement` (config load; the `shots.test.ts` sample parses with it) and `ui-review`'s `findings` + `screenshots` (config load, and the hand run).
6. **The script pushes to `assets/<feature>`**: `screenshots-script.int.test.ts`.
7. **`docs/github.md`**: `assets/<feature>` and what pushes it, a grep in the demo script fails on `assets/pr-`.

## Tickets (suggested split)

1. `shoot.ts` takes declared shots: `--shots`, `route`, the schema, README, tests (viewer).
2. The `screenshots` script, its test, `docs/github.md` (factory).
3. Core: the two slots/sentences, docs, sync. Ships `feature.screenshots` and the `apply-review` sentence.
4. The `viewer` graph, scopes, handoffs, `ui-review` skill, slot, recipe, demo. Depends on 1, 2 and 3.

Tickets 1 to 3 touch source or the factory's tooling, so they go through `ticket` (they change no page of the viewer): ticket 4 changes only `.factory/`, `demo/` and docs, so `ticket` too. The first `viewer` ticket is the hand run of criterion 2.
