# The decisions and gates speak both languages

Graph: viewer
Depends on: 01-viewer-i18n-foundation

## Goal

Move the texts of the decision cards, lists, counters and panels, and the notifications that announce a decision, to the catalogues.

## Scope

- `packages/viewer/src/components/decisions/**`, `components/tracker-issues-field.tsx`
- `run/decisions/**`, `run/guide.ts`, `run/notify.ts`, `run/done-toast.ts` (event-time: read the `i18n` instance), `run/derive.ts`
- `en.json`, `fr.json` (`decisions.`, `notify.` keys), tests

## Acceptance criteria

1. The decisions panel, cards, counters and sections show English with `en` and the current French wording with `fr` (browser test).
2. A notification and the done toast are in the current language at the moment they fire, including after a switch (unit test with the instance set to each language).
3. Plural counts are plural keys, correct in both languages.
4. Decision text written by Bernard (question, choice, why) is not translated.
5. Kept: existing `decisions`, `scope`, `filter`, `done-toast`, `guide`, `derive`, `waits` tests pass with the same results.
6. Catalogues hold the same keys and variables; `pnpm check` passes.

## Leaves out

Other pages.
