# Analyse again a feature whose optimise.json does not match the schema

Graph: `ticket`

Depends on: none

## Goal

An `optimise.json` on a base branch that does not parse against `OptimiseFileSchema` (an older version's, or a damaged one in today's format) no longer marks its feature as analysed. The digest lists the feature in `features` with its causes and its steps' profile, and a change to the file moves the date from which its causes are followed.

## Scope

- `packages/cli/src/digest.ts`: `analysesOf` adds a feature to `analysed` only when its file parses, and no longer returns `skipped`. `Digest.skipped` stays for unreadable records (`readingsOf`). `followedFrom` calls the renamed function.
- `packages/cli/src/follow-up.ts`: `analysisOf` returns `Analysis | undefined`, `undefined` when the file fails the schema; drop the `messageOf` import if unused.
- `packages/cli/src/remote-records.ts`: rename `addedAt` to `changedAt`, take the latest commit that adds or modifies the file (`--diff-filter=AM`, still `--first-parent` over the base refs); the error reads "no commit of the base branches adds or modifies". Update the `Repo` type if it names it. Use `git grep addedAt` for every other mention.
- `packages/cli/test/digest.int.test.ts`: rewrite "lists as skipped a feature whose optimise.json does not match the schema…" and "lists as skipped a feature whose optimise.json has the old format…"; add the date test; fix the other assertions of those fixtures that counted the feature as analysed.

## Acceptance criteria

1. A feature whose `optimise.json` on the base branch does not match the schema is in the digest's `features`, with its causes (`failure:implement:only-analysed`) and profile, and not in `skipped` (test).
2. A file with the old format (`step`, optional `failureClass`, no `key`) gives the same: the feature is in `features`, absent from `skipped`, and its old entries are not followed (test).
3. A damaged file in today's format is treated the same way (test).
4. A feature whose `optimise.json` matches the schema is still left out of `features` (existing test stays green).
5. An `optimise.json` added on the base branch at one date, then modified at a later date, gives a follow-up dated by the later commit, so a failure between the two dates does not count as `recurred` (new test).
6. A file changed only on a branch that is not merged changes nothing in the digest (existing behaviour, test stays green).
7. Records that cannot be read are still listed in `skipped` (existing test stays green).
8. `pnpm test:int packages/cli/test/digest.int.test.ts`, lint and types pass.

## Leaves out

- Reading, converting or matching the findings of an old file.
- Docs and the demo: ticket 02.
- Causes on steps no pipeline declares any more (#96).
