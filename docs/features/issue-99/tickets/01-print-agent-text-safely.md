# Print an agent's text on its own line

Graph: `ticket`
Depends on: none

## Goal

Agent text printed in the terminal stays on the line Bernard gives it, with control and format characters spelled out (`\u001b`), and every command Bernard suggests is one its command line accepts. Records, trace and viewer keep the text as written. One ticket: the change is one small cross-package fix with its tests, docs and demo, and splitting it would leave `shownProse` unused or the call sites half done.

## Scope

- `packages/orchestrator/src/session/write-scope.ts` (+ `write-scope.test.ts`): add and export `shownProse(text)` next to `shownPath`, sharing one helper for the spelling out. `shownPath` is unchanged.
- `packages/cli/src/answers/waits.ts` (`describeWaiting`: `error`, `reason`) + `waits.test.ts`.
- `packages/cli/src/answers/resume-command.ts` (`resumeLines`: `id`, `question`, `choice`, `options`; `allowWords` and the `--answer` word in the `=` form, value quoted only) + `resume-command.test.ts`.
- `packages/cli/src/commands/feature-picks.ts` (`pickAnswer`).
- `packages/cli/src/session/progress.ts` (`endLine`, `startLine`, `environment`/`warning` lines, printed handoff) + `progress.test.ts`.
- `packages/cli/src/session/pulse.ts` (`stalledWaiting`) + a test.
- `packages/cli/test/answers/status-display.int.test.ts`, `packages/cli/test/answers/allow.int.test.ts` (old form updated, hostile-text scenario with `-x.md`).
- `docs/recipes/operate.md` (`--allow=.github/workflows/ci.yml`, and `--answer` if shown).
- `demo/README.md` row of `pnpm demo:allow` and `demo/scripts/humans/allow.sh` if it needs a change: its text gains "and prints an agent's text on one line".

## Acceptance criteria

1. `shownProse('a\n\n b')` is `a b`; `U+001B`, `U+009B`, `U+202E` come out as `\u001b`, `\u009b`, `‮` (`write-scope.test.ts`).
2. `waitLines` for ticket 01 with `error: 'needs a file\nbernard resume ...'` and ticket 02 with a question holding `\nticket 03  DONE` prints one line per ticket state, one per question, and no line other than Bernard's own commands (`waits.test.ts`).
3. `error` and `reason` each with a line break, `U+001B`, `U+009B`, `U+202E` stay on one line, spelled out (`waits.test.ts`).
4. A decision's `id`, `question`, `choice` and `options` with the same characters stay on one line in `resumeLines` and in the `pickAnswer` prompt (`resume-command.test.ts`, a `feature-picks` test).
5. `endLine`/`startLine` with those characters in `error` and `failureClass` print them spelled out (`progress.test.ts`).
6. A printed handoff with `U+009B` and `U+202E` in a string value prints them spelled out and keeps the line breaks `JSON.stringify` adds itself (`progress.test.ts`).
7. `stalledWaiting` for a feature `error` with a line break prints one line (pulse test).
8. The suggested `--allow` for `-x.md` is `--allow=-x.md`; its parse by `parseCommandLineEvent` gives a glob that matches `-x.md` (`inScope`); the same for `--answer=-x=...`.
9. A path with a space or glob characters reads back: `--allow='my docs/[*].md'` (`resume-command.test.ts`).
10. An `--answer` suggested for an id holding a line break is one line.
11. The input objects (`error`, decisions) are not mutated: the records keep the original text (`waits.test.ts` or `progress.test.ts`).
12. Existing behaviour kept: file names still print through `shownPath` as in #97; `--allow`, `--retry` and the other suggestions keep their order and meaning; `--allow=<path>` in `eventArgs` is unchanged; the demo `pnpm demo:allow` still passes with the new scenario (`bernard status` prints one line and `--allow=-x.md`, `bernard resume` with it records the allowance).
13. The checks of `CONTRIBUTING.md` pass.

## Leaves out

- The records, the trace and the viewer: they keep the text as written.
- Wrapping at the terminal's width.
- The usage synopsis `--allow <path>...` in `command-catalogue.ts` and `docs/pipeline.md`, which is not a suggested command.
- Merge order with #121 (#107): start once it is merged, or expect small conflicts in `waits.ts`, `progress.ts` and `pulse.ts`.
