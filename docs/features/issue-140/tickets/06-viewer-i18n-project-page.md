# The project page speaks both languages

Graph: viewer
Depends on: 01-viewer-i18n-foundation

## Goal

Move the project page, English today, to the catalogues, with a French translation.

## Scope

- `packages/viewer/src/routes/project.tsx`, `project.index.tsx`, `project.steps.tsx`, `project.config.tsx`
- `components/project/**` (hand-made plurals of `features-table.tsx`; `step-kinds.ts` table as `as const` keys), `interventions.ts`
- `en.json` (the existing wording as the source), `fr.json` (new translation), tests

## Acceptance criteria

1. The project page, its steps and config tabs, charts, tables, export menu and filters show the existing English with `en` and French with `fr` (browser test over both).
2. Chart labels, tooltips and accessible names are translated; numbers and dates follow the language.
3. Plurals follow the language (unit tests).
4. The adapter and project names, and step kinds' own identifiers, are not translated.
5. Kept: `project-page.int.test.ts` and `step-kinds.test.ts` pass in `en` unchanged; the export still yields the same file content.
6. Catalogues hold the same keys and variables; `pnpm check` passes.

## Leaves out

Other pages.
