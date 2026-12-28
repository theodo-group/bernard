# Plan: an agent's text stays on its line in the terminal (#99)

## Approach

Agent text is printed as the agent wrote it, so a line break forges a line of Bernard's own and an escape sequence
hides others. The fix is at the print sites only: the records, the trace and the viewer keep the text as written.
`bernard resume --allow -x.md` is also refused by the command line; the suggested commands use the `=` form.

No ADR: the decision follows ADR-0060/#97 (what a file name does) and the issue's macro-strategy, and changes no
contract. No IDR rule changes either.

## Changes

1. `packages/orchestrator/src/session/write-scope.ts`, next to `shownPath`: add and export `shownProse(text)`.
   It replaces each run of whitespace (`\s+`, which covers `\n`, `\r`, `U+0085`, `U+2028/9`) by one space, trims,
   then spells out `\p{Cc}` and `\p{Cf}` characters as `\uXXXX` (the same replacement as `shownPath`, shared through
   one helper). Code points above `U+FFFF` follow `shownPath`'s existing behaviour. `shownPath` is unchanged.
2. `packages/cli/src/answers/waits.ts` (`describeWaiting`): `error` and `reason` go through `shownProse`.
3. `packages/cli/src/answers/resume-command.ts` (`resumeLines`): a decision's `id`, `question`, `choice` and each
   option go through `shownProse` in the listing line. The suggested `--answer=<id>="<text>"` word is built from the
   id with `quoteForReading`, then folded with `shownProse` so that a line break in an id cannot forge a line: for
   such an id the suggestion is a hint, not copy-pasteable. Choice: one line outweighs copy-paste there.
4. `packages/cli/src/commands/feature-picks.ts` (`pickAnswer`): the prompt `${id}: ${question}` and the placeholder
   (`choice`, `options`) go through `shownProse`.
5. `packages/cli/src/session/progress.ts`: `endLine` (`error`, `outcome.failureClass`, `outcome.error`), `startLine`
   (`failureClass`, step ids of failures), the `environment` and `warning` lines' `error`/`message` go through
   `shownProse`. For a printed handoff, `JSON.stringify(...)` output has its remaining control and format characters
   spelled out with the same helper, applied per line so the line breaks JSON adds itself stay.
6. `packages/cli/src/session/pulse.ts` (`stalledWaiting`): `snapshot.context.error` goes through `shownProse`.
7. `allowWords` writes `--allow=<path>` and the `--answer` word `--answer=<id>="<text>"`, the `=` form `eventArgs`
   uses. Only the value is quoted (`--allow='my docs/[*].md'`), which the shell reads back as `--allow=my docs/[*].md`.
8. Docs: the example in `docs/recipes/operate.md` (`--allow=.github/workflows/ci.yml`), plus its decisions section if
   it shows `--answer`. Tests that expect the old form are updated.

## Decisions

- Prose folds whitespace to one space (the issue's choice): an `error` of one line per problem loses them in the
  terminal; the viewer shows it whole.
- `shownProse` lives in the orchestrator package beside `shownPath`, since the CLI already imports `shownPath` from there.
- Long text may still wrap at the terminal width; accepted, as the issue says.

## Tests (written first)

- `write-scope.test.ts`: `shownProse` folds `a\n\n b` to `a b`, spells out `U+001B`, `U+009B`, `U+202E`.
- `waits.test.ts`: `waitLines` for ticket 01 with `error: 'needs a file\nbernard resume ...'` and ticket 02 with a
  question holding `\nticket 03  DONE`: one line for each ticket's state, one per question, and no line other than
  Bernard's own commands. Each of `error`, `reason` with a line break, `U+001B`, `U+009B`, `U+202E`.
- `resume-command.test.ts`: the same four characters in a decision's `id`, `question`, `choice`, `options`; the
  `--allow` suggested for `-x.md` is `--allow=-x.md`; a quoted path reads back: `--allow='my docs/[*].md'`; a test
  that feeds the suggested `--allow=` word to the command line parser (`parseCommandLineEvent` of
  `command-line-event.ts`) and gets a glob that matches `-x.md` (`inScope`); the same for `--answer=-x=...`.
- `progress.test.ts`: `endLine`/`startLine` with those characters in `error` and `failureClass`; a handoff with
  `U+009B` and `U+202E` in a string value prints them spelled out and keeps its indented line breaks.
- `pulse` stall: a test of `stalledWaiting` output (or `waitLines` path) for a feature `error` with a line break.
- Update `resume-command.test.ts`, `status-display.int.test.ts`, `allow.int.test.ts` for the `=` form.

## Acceptance criteria

- Reproduction prints one line per ticket state, one per question, only Bernard's commands: `waits.test.ts`.
- Agent text stays on its line, controls spelled out, for every site of the table: unit tests above per site.
- Every suggested command is accepted by its command line: the parse-back tests; `allow.int.test.ts`.
- Records, trace and viewer keep the original text: no change to what is recorded; a test in `waits.test.ts` or
  `progress.test.ts` asserts the input object's `error` is not mutated.
- `CONTRIBUTING.md` checks pass: run them before the end.

## Demo

`pnpm demo:allow` (`demo/scripts/humans/allow.sh`, listed under _What it shows_ in `demo/README.md`) runs
`allow.int.test.ts`: add a scenario where a step restores `-x.md` and returns an `error` with a line break and
`U+001B`; `bernard status` prints one line and `--allow=-x.md`, and `bernard resume` with it records the allowance.
The README row stays, its text gains "and prints an agent's text on one line".

## Order

Start once #121 (#107) is merged, or expect small conflicts in `waits.ts`, `progress.ts` and `pulse.ts`.
