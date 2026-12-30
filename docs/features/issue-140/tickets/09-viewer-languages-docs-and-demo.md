# Docs quote the English labels, and a demo shows both languages

Graph: ticket
Depends on: 01-viewer-i18n-foundation, 03-viewer-i18n-feature-pages, 04-viewer-i18n-attempts, 05-viewer-i18n-decisions, 06-viewer-i18n-project-page, 07-viewer-i18n-launches-and-errors

## Goal

The docs and demo scripts quote the viewer's English labels, and `pnpm demo:viewer-languages` shows the viewer in both languages (plan.md §8, Demo).

## Scope

- `packages/viewer/README.md`, `docs/observability.md`, `docs/overlay/tracker.md`, `demo/scripts/started-by.ts`, `started-by.sh`, `stop.ts`, `viewer.sh`: French labels become the English ones; `git grep` for any other French viewer label in `docs/`, `demo/`, `README.md`, `packages/docs/`
- `demo/scripts/viewer-languages.sh` and `.ts` (Playwright, as `demo:screenshots`), the `demo:viewer-languages` alias in `package.json`, `demo/README.md` under _What it shows_
- `pnpm docs:screenshots` and `demo:screenshots` shoot in English (the docs' screenshots, if their assets change, under `docs/assets/**`)
- `scripts/checks/demos.ts` expectations, if the listing check needs it

## Acceptance criteria

1. `git grep` of the French labels the ticket lists finds none in the files above.
2. `pnpm demo:viewer-languages` needs no Coder and no Claude token, serves the viewer on the fixture runs, and passes: a `fr-CA` browser shows French with `lang="fr"`, `de-DE` shows English, the header switch changes text and dates without leaving the page, a reload keeps the choice.
3. The script exits non-zero when one of those claims is false (checked by breaking one).
4. `demo/README.md` lists it under _What it shows_, and the `demos` check passes.
5. Kept: the other demos and `demo:screenshots` still pass.

## Leaves out

The documentation site's own pages beyond quoted labels, any platform configuration.
