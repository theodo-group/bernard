# The `feature.paragraphs` slot of the core `prepare` skill

Graph: `ticket`.
Depends on: none.

## Goal

Let a project add paragraphs to the description of the feature's pull request. This repo fills the slot with the `not-run` demos and their reasons, and the demo app fills it with its migrations.

## Scope

- `core/skills/prepare/SKILL.md`: a bullet for the `feature.paragraphs` slot after the `featureCloses` bullet, placed after the template's last paragraph and before the drafted issues, for `kind: 'feature'` only. Default text: "Add no paragraph."
- `core/README.md`: a row in the table of slots (`prepare`).
- `docs/overlay/skills.md`: a row in the slots table, default "None."
- `docs/overlay/pipeline.md` (the sentence next to `feature.closes`): one more sentence on the new slot.
- `.factory/slots/feature.paragraphs.md`: lists each `not-run` demo with its reason. It reads the highest `verify-<n>` directory of each ticket under `docs/features/<feature>/.pipeline/<ticket>/`, its `handoff.json`, `handoff.results` entries with `state: 'not-run'` (shape: `{ kind, name, state, reason? }`). Output: `**Demos not run:**`, then one bullet per demo (ticket, command, reason); a feature with none leaves the paragraph out. If the tickets' `.pipeline/` folders are not in the working copy of the `ready-for-review` segment, the text reads them with `git show origin/bernard/records:<path>` (ADR-0063).
- `demo/app/.factory/slots/feature.paragraphs.md`: a **Migrations** paragraph that lists the files of `db/migrations/` the tickets add, or is left out.
- Every file `git grep` finds naming the `featureCloses` bullet or the slots table of `prepare` that must stay in step (README, CONTEXT.md, docs, fixtures).
- Rendered output: `pnpm sync:all` (the repo's `.claude/`, the fixtures) and `bernard sync --cwd demo/app`.

## Acceptance criteria

1. The rendered `prepare` skill of this repo contains the `feature.paragraphs` text, and the rendered `prepare` skill of the demo app contains its **Migrations** paragraph (a test or a grep on the rendered files).
2. A project that does not fill the slot renders "Add no paragraph." and its `prepare` output is otherwise unchanged (the fixtures' rendered `prepare` skills differ only by that bullet).
3. The slot applies to `kind: 'feature'` only: the rendering for other kinds is unchanged.
4. `docs/overlay/skills.md` and `core/README.md` list the slot.
5. `pnpm check:sync`, `pnpm check:consumers`, `pnpm check:docs`, `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.

## Out of scope

The `verify` script that produces the `not-run` results, the `docs-demo` graph, the demo script and the `demo/README.md` entries (ticket 04).
