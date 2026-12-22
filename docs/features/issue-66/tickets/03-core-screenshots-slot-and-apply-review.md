# 3. Core: the `feature.screenshots` slot and the `apply-review` sentence

Graph: `ticket`. Depends on: none.

## Goal
Ship what the core needs for a graph with a second review lane (plan §3, §6): a `feature.screenshots` slot in `prepare`, and a sentence in `apply-review` for the handoff fields a project adds beside `findingsFrom`.

## Scope
- `core/skills/prepare/SKILL.md`: the slot `feature.screenshots`, in the `featureSection` bullets after the paragraphs of the template and before the drafted issues, default "Add no paragraph".
- `core/skills/apply-review/SKILL.md`: when the failures hold another lane's handoff, answer its findings in the fields the handoff adds beside `findingsFrom`, if it has any.
- Every file `git grep` finds naming the slots of `prepare` or the `apply-review` text: `core/README.md`, `docs/overlay/skills.md`, `docs/overlay/pipeline.md`, `docs/glossary/work-units.md`, the rendered `.claude/skills/**`, `demo/app/.claude/skills/**`, `fixtures/**` (every rendered `prepare` and `apply-review`), and the slot lists in the tests of `packages/cli`.
- Rendered files come from `bernard sync`, never by hand.

## Acceptance criteria
1. `prepare` renders the slot with its default when the overlay has no `feature.screenshots.md` (sync test / fixtures diff).
2. A project's `.factory/slots/feature.screenshots.md` replaces the default (test).
3. `pnpm check:sync` passes and the fixtures and the demo app's overlay are regenerated.
4. `apply-review` renders the sentence; its behaviour with only `findingsFrom` is unchanged (existing tests pass).
5. The slot and the sentence are listed in the docs that list the slots.

## Out of scope
This repo's own `feature.screenshots.md`, the `viewer` graph.
