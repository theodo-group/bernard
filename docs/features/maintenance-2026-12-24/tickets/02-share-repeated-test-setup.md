# Share the setup repeated across five long test files

Depends on: none

Graph: `test-hygiene`

## Goal

Five tests files, read by the test-hygiene step, repeat the same setup and assertions by hand. Share them so that each file gets shorter and clearer, without changing what the tests prove.

## Scope

- `packages/orchestrator/test/replay-from-record.test.ts`
- `packages/orchestrator/test/feature-run.test.ts`
- `packages/orchestrator/test/helpers.ts`
- `packages/contracts/src/config.test.ts`
- `packages/cli/test/optimise/digest.int.test.ts`
- `packages/cli/test/helpers/records/merged-records.ts`
- `packages/viewer/test/feature-page.int.test.ts`
- the test helpers of `packages/viewer/test/`

## Acceptance criteria

1. `replay-from-record.test.ts`: `observeFeature({ feature, naming, records })` is written out 13 times, `resumeFeature({ ... })` by hand 8 times though `resumed` exists in `helpers.ts`, and the `implement -> report` delivery graph inline 6 times. Add an `observed(records)` helper, let `resumed` accept raw records, and share one implement-then-report delivery constant. Check: no repeated literal call remains, and the suite passes with the same test count.
2. `replay-from-record.test.ts`: the two gate tests ("passes a gate on an approval" and "...on a merge") differ only by the event, and the three "runs again, as a crash, ..." tests differ only by the `rejoin` script and the error. Fold them into one `it.each` each, and extract a helper for the duplicated `inspect`/`waitingOf` capture. Check: every case still runs, under its own title.
3. `feature-run.test.ts`: the `createActor(createFeatureMachine(...))` block with `aPipeline` built twice is repeated in three crash tests; `start` in `helpers.ts` cannot take machine options. Give `start` an optional machine-options argument and use it there. The two `{ id: DecisionId.parse('q1'), ... }` literals (lines 324, 335) become `aDecision({ id: 'q1', ... })`. Check: no `createActor(createFeatureMachine` remains in the three tests and no decision literal.
4. `feature-run.test.ts`: the tickets-request tests ("requests an agent session for tickets when the pipeline sets no command", "puts no effort in the request of a step that sets none", "runs the handoff tickets and no model when it sets none") share a setup and assert `handoff: 'tickets'` twice. Merge them into one test of the default tickets request, and hoist the twice-built `mobile` constant and runner of "several ticket graphs". Check: the merged test asserts prompt, handoff, no tier and no effort.
5. `config.test.ts`: the minimal config is rebuilt 14 or more times and `.error?.issues.map((issue) => issue.path.join('.'))` about 25 times. Declare one top-level `MINIMAL`, a `parseWith(extra)` helper and a `pathsOf(parsed)` helper, rebuild the `with*` and tracker helpers on them, and drop the two local `base` consts. Check: no inline minimal config and no inline issue-path mapping remain.
6. `config.test.ts`: the one-assertion Asana (about lines 654-668) and GitHub (609-619) tracker refusal tests have identical bodies. Turn each group into one `it.each` table of title and tracker input. Check: each case still expects `success` false.
7. `digest.int.test.ts`: `digest({ cwd, createRecordReads: branchRecordReads, env: {} })` is called about 20 times, `.steps.find(... 'implement')` 4 times, and the `flaky` and `steady` pipelines are identical literals in two describes. Add `digestOf(cwd)` and `stepOf(digested, 'implement')`, share one top-level pipeline, and build the `selfReviewed`/`validating` variants with a small `ticketGraph({ maxFailures, handoff })` factory in `helpers/records/merged-records.ts`. Check: the calls and literals are gone and the suite passes.
8. `feature-page.int.test.ts`: the fixture copy-and-edit sequence (`cpSync`, read events, rewrite lines, write back) is written 5 times, the `resumes` array with its refusing `resume` stub about 5 times, and the tooltip mouse-move loop twice. Add `withEditedEvents(name, (lines) => lines)`, `recordingResume()` returning `{ resumes, actions }`, and `hoverUntilTooltip(page, trigger, tooltip)`. Check: no hand-written copy sequence remains. The browser tests skip without Chromium, so run them where it is installed.

## Out of scope

- The other 428 test files and the 628 app files the hygiene steps left unread: they come back in the next scan.
- The 60_000 timeout repeated in `feature-page.int.test.ts` and the full-config `toEqual` in `config.test.ts`: earlier decisions keep them.
- Any change to production code.
