# The feature page, its graph, filters and actions speak both languages

Graph: viewer
Depends on: 01-viewer-i18n-foundation

## Goal

Move the texts of the feature page to the catalogues (plan.md §4).

## Scope

- `packages/viewer/src/routes/features.$feature.tsx`, `.index.tsx`, `.machines.tsx`
- `components/graph/**` (hand-made plurals of `pipeline.tsx`), `components/filters/**`, `components/actions/**`
- Shared small components they use: `status.tsx`, `stat.tsx`, `slow-badge.tsx`, `tooltip-link.tsx`, `work-total.tsx`, `side-drawer.tsx`, `dialog.tsx`, `tone.ts`, `pipeline-label.ts`
- `run/` helpers that feed them and render no component (`work.ts`, `lanes.ts`, `usage.ts`, `peak.ts`, `waits.ts`, `ran-steps.ts`): take `t`, or return keys
- `en.json`, `fr.json` (`feature.`, `actions.`, `filters.`, `common.` keys), the page's browser tests

## Acceptance criteria

1. The feature page, its machines tab, its graph, its filter bar and the stop/resume/wait dialogs show English with `en` and the current French wording, unchanged, with `fr` (browser test over both).
2. Tooltips, accessible names and page titles of these pages are translated.
3. Plurals of the graph and tables follow the language (`1 step`, `2 steps`; French `many` where asked) (unit tests).
4. Dates, durations and numbers follow the language.
5. Kept: the feature page's existing browser tests pass; route, filters and open drawers survive a language switch.
6. `en.json` and `fr.json` hold the same keys and `{{variables}}`; `pnpm check` passes.

## Leaves out

Attempt page and drawers, decisions, project page, launches (other tickets). Handoffs, logs, step names and ticket titles are not translated.
