# The attempt page and its drawers speak both languages

Graph: viewer
Depends on: 01-viewer-i18n-foundation

## Goal

Move the texts of the attempt page and the drawers to the catalogues.

## Scope

- `packages/viewer/src/routes/features.$feature.attempts.tsx`
- `components/attempt/**` (hand-made plurals of `handoff-view.tsx` and `log-panel.tsx`; `review-rows.ts`, `handoff-tree.ts` where they hold texts)
- `run/log-filter.ts`, `run/follow-tail.ts`, `run/tail.ts` where they hold texts
- `en.json`, `fr.json` (`attempt.` keys), tests

## Acceptance criteria

1. The attempt page, the review, subagents table, log panel and the handoff view show English with `en` and the current French wording with `fr` (browser test over both).
2. Counts of findings, lines and files are plural keys correct in both languages (unit test).
3. Tooltips and accessible names are translated.
4. Text Bernard shows but did not write (handoff content, log lines, subagent names) is untouched.
5. Kept: existing attempt tests (`attempt-reason`, `tail`, `review-rows`, `handoff-tree`) pass; the log's follow-tail and filters keep working after a language switch.
6. Catalogues hold the same keys and variables; `pnpm check` passes.

## Leaves out

Other pages. Other tickets edit the same catalogues in other key areas: rebase on a conflict.
