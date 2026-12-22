# Document and show the re-analysis of old optimise.json files

Graph: `docs-demo`

Depends on: 01-reanalyse-unparsed-optimise

## Goal

The guide and the demo state and show the new rule: a feature whose `optimise.json` does not match today's schema is analysed again, and the next `optimise` run replaces the file.

## Scope

- `docs/recipes/operate.md` l.226-227: a file that matches the schema on the base branch is never analysed again; one that does not (an older version's, or a damaged one) is analysed again and the next `optimise` run replaces it. Remove "The digest lists a file of another shape as skipped".
- `demo/scripts/old-records.ts`: add feature `120` with a v0.1.3 `optimise.json` (`step` in place of `key`) among the records committed on the remote; print the digest and assert `120` is in `features`, not in `skipped`; replace the file with one in today's format (`{ analysedAt, causes: [], followUps: [] }`) in a second commit on the base branch (`commitRecordsOnRemote`), run the digest again and assert `120` is out of `features`. Adjust the existing `causes.length !== 1` assertion.
- `demo/scripts/old-records.sh`: header comment.
- `demo/README.md` l.77: the old records entry mentions it.
- Run `grep -rn "skipped" docs CONTEXT.md` and update an IDR or glossary entry only where it states the old rule. ADR-0055 is not edited.

## Acceptance criteria

1. `pnpm demo:old-records` exits 0, its first digest lists `120` in `features` and not in `skipped`, and its second digest, after the replacement, leaves it out.
2. The existing assertions of the demo (status, resume refusal, API rows, view) still pass.
3. `docs/recipes/operate.md` no longer says a file of another shape is skipped, nor that every `optimise.json` is never analysed again (`git grep` finds neither phrase).
4. `demo/README.md` describes the feature 120 step in the old records entry.
5. Lint and docs checks of the repo pass.

## Leaves out

- Any source change under `packages/cli/src`.
- Editing ADR-0055 (#61 writes the rule in the IDR `optimise`).
