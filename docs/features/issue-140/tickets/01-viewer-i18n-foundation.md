# The viewer speaks English and French: foundation and home page

Graph: viewer
Depends on: none

## Goal

Land the translation machinery of the plan (ADR-0083, plan.md §1-4, §7) and move the home page onto it, so the later tickets only move texts.

## Scope

- `packages/viewer/package.json`, `pnpm-lock.yaml`: `i18next` and `react-i18next` as devDependencies
- `packages/viewer/src/i18n/`: `locales/en.json`, `locales/fr.json`, `languages.ts`, `detect.ts`, `i18n.ts` (with `CustomTypeOptions`), `language.ts` (`useLanguage()`, remembered in `localStorage`, `<html lang>` effect), unit tests
- `packages/viewer/src/main.tsx`: imports `i18n` before rendering; `I18nProvider locale={language}` around the app
- `packages/viewer/index.html`: `lang="en"`, no inline script
- `packages/viewer/src/routes/__root.tsx`: `LanguageSwitch` beside `ThemeSwitch`; the root's own texts and page titles
- `packages/viewer/src/format.ts` and its test: no `fr-FR`, units and labels through the catalogue, `useFormat()` hook; `run/environment-line.ts` uses `Intl.NumberFormat`
- The home page: `components/home/**`, `routes/index.tsx`, and the helpers it alone uses (`launch-steps.ts`, `feature-filter.ts`, `feature-label.ts` as needed), including the `Nouveau run` form
- `packages/viewer/test/helpers.ts`, every `*.int.test.ts`, `screenshots/shoot.ts`: one shared locale `en`, tests look for English
- `packages/viewer/test/language.int.test.ts`: the new browser test
- `docs/idr/viewer-texts.md` (via the `idr` skill): catalogue format, language list, detection, remembered choice, the rule for modules without components

## Acceptance criteria

1. `detectLanguage`: `['fr-CA']` gives `fr`, `['de-DE']` gives `en`, `[]` gives `en`, `['de', 'fr']` gives `fr`, a supported stored choice wins over the browser, an unsupported stored value is ignored (unit test).
2. A browser with `locale: 'fr-CA'` shows the home page in French with `<html lang="fr">`; `de-DE` shows English with `lang="en"` (browser test).
3. The header switch is on every page, project page included. Clicking it changes the page text and `<html lang>` with no reload, and keeps the route and the scroll position (browser test).
4. The choice survives a reload; a stored `language` that is not supported is ignored (browser test).
5. A HeroUI text (a close button's name or a date picker's) is in French when the language is French (browser test).
6. `useFormat()` dates, numbers, durations, sizes and relative times are correct in `en` and `fr`; plural keys of the home page are `_one`/`_other` (`_many` for French where `Intl.PluralRules` asks) (unit tests).
7. `grep -r "fr-FR" packages/viewer/src` is empty; `environment-line.ts` writes no hand-made decimal comma.
8. Every French text of the home page is the current wording, moved unchanged to `fr.json`; the English is its translation.
9. Kept: the other pages still render and their existing browser tests pass, on the shared `en` locale; the theme switch and its remembered choice are untouched.
10. Texts are keyed by literal, never by concatenation; `pnpm check` passes (typecheck rejects a key absent from `en.json`).

## Leaves out

The other pages, the CI text check, `CONTRIBUTING.md`, the docs and demo, the CLI.
