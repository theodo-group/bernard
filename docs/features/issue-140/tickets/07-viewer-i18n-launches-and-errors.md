# Launches, the Bernard mascot and the error pages speak both languages

Graph: viewer
Depends on: 01-viewer-i18n-foundation

## Goal

Move what remains in `packages/viewer/src` to the catalogues, so no French stays in a component.

## Scope

- `packages/viewer/src/routes/launches.$launchId.tsx`, `run/launch.tsx`, `run/context.tsx`, `run/current-run.ts`, `run/trace.ts`
- `components/bernard/**` (`standing.ts`, peek, loading, looks), `components/error-page.tsx`
- Anything else `git grep` finds with a French letter or word under `packages/viewer/src` (not `dev/`)
- `en.json`, `fr.json` (`launch.`, `errors.` keys), tests

## Acceptance criteria

1. A launch page, the mascot's lines and the error pages (not found, crash) show English with `en` and the current French with `fr`; `document.title` follows (browser test).
2. A CLI message shown in the viewer, such as the reason a launch is refused, stays in English in both languages.
3. `git grep -nP "[éèêàçùôîï]" packages/viewer/src -- ':!*.json' ':!*.test.*'` finds only comments or none of the viewer's texts.
4. Kept: `standing.test.ts` and the launch browser flows pass.
5. Catalogues hold the same keys and variables; `pnpm check` passes.

## Leaves out

The development bar (`packages/viewer/dev/`).
