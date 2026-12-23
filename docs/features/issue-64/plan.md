# Plan: analyse again the features whose optimise.json an older version wrote (#64)

Slug: `reanalyse-old-optimise`. No ADR: the ticket applies the rule it states, ADR-0055 is not edited, and #61 writes the rule in the IDR `optimise`.

## Approach

An `optimise.json` that does not parse against `OptimiseFileSchema` stops marking its feature as analysed. The digest then treats the feature as live: it lists it in `features` with its causes and its steps' profile, and `optimise` replaces the file in today's format. The old findings are dropped, never converted.

## Changes

1. `packages/cli/src/digest.ts`, `analysesOf`: keep a feature in `analysed` only when `analysisOf` returns a parsed file. Features whose file does not parse go neither in `analysed` nor in `skipped`. Drop the `skipped` field of the return value, and the `skipped` branch of the result of `analysisOf`. `Digest.skipped` stays: unreadable records still fill it (`readingsOf`).
2. `packages/cli/src/follow-up.ts`, `analysisOf`: return `Analysis | undefined`, `undefined` when the file is absent or fails the schema (a damaged file in today's format too). The `messageOf` import goes if unused. A feature whose file is absent is skipped before the call by `repo.holds`, so `analysisOf` only handles a held file.
3. `packages/cli/src/remote-records.ts`: rename `addedAt` to `changedAt` and take the latest commit that adds or modifies the file (`--diff-filter=AM`, still `--first-parent` over the base refs, still the latest date). The error reads "no commit of the base branches adds or modifies". Update the caller in `digest.ts` (`followedFrom`) and the type of `Repo` if it names it. A replaced file is modified on the base branch by the merge of the `optimise` pull request, so a `changed` cause is followed from that merge, not from the old file's date (criterion 3).
   - Decision: a later edit of a valid file moves its date too. Accepted: only `optimise` writes the file, and the later date can only turn a `recurred` into a `pending`, never invent a failure.
4. Tests, `packages/cli/test/digest.int.test.ts`:
   - "lists as skipped a feature whose optimise.json does not match the schema…" (l.490) becomes: lists it in `features`, not in `skipped`, with its causes (`failure:implement:only-analysed`).
   - "lists as skipped a feature whose optimise.json has the old format…" (l.1175) becomes: `old-format` is in `features`, `skipped` does not hold it, and its entries are followed no more. Adjust the expected `features` and the other assertions of its fixture that counted it as analysed.
   - Add one test beside "follows a changed entry from the merge…": an `optimise.json` added on the base branch at one date, then modified (replaced) at a later date, yields a follow-up dated by the later commit.
   - Fix the other assertions that listed features (`names`, `features` lists) in the same fixtures.
5. Docs: `docs/recipes/operate.md` l.226-227: a feature whose `optimise.json` on the base branch matches the schema is never analysed again; one that does not, an older version's or a damaged one, is analysed again and the next `optimise` run replaces the file. Remove "The digest lists a file of another shape as skipped". `demo/README.md` old records entry (l.77): add the feature with a v0.1.3 `optimise.json` in the digest, then left out once the file is replaced. ADR-0055 is untouched. Check `CONTEXT.md`, `docs/glossary/` and `docs/idr/` for the old rule with `grep -rn "skipped" docs`, and update an IDR only where it states it today (an IDR is current rules; ADRs stay).
6. Demo, `demo/scripts/old-records.ts` (run by `pnpm demo:old-records`): add a feature `120` with a v0.1.3 `optimise.json` (`{ analysedAt, causes: [{ step, failureClass, ... }] }`, `step` in place of `key`) among the records committed on the remote. Print the digest: assert `120` is in `features` and not in `skipped`. Then replace the file with one in today's format (`{ analysedAt, causes: [] , followUps: [] }`) in a second commit on the base branch with `commitRecordsOnRemote`, run the digest again, and assert `120` is out of `features`. Update the header comment of `old-records.sh` to mention it. The existing assertion `causes.length !== 1` is adjusted to the causes the new feature adds.

## Acceptance criteria

1. Digest lists the feature in `features` with causes and profile, not in `skipped`: the two rewritten tests, and the demo's first digest.
2. After the replacement is on the base branch, the next digest leaves it out: a test in `digest.int.test.ts` that holds a valid file, and the demo's second digest.
3. Date of a replaced file: the new test (added then modified, date of the modification) and `--diff-filter=AM`.
4. Nothing by hand: no new command or flag; `optimise` already writes the file for every live feature.
5. `pnpm demo:old-records` asserts 1 and 2.

Run `pnpm test:int packages/cli/test/digest.int.test.ts`, then lint and types via the repo checks.
