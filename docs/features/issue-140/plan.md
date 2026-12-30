# Internationalise the viewer, in English and French to start with

ADR: [ADR-0083](../../adr/0083-how-the-viewers-texts-are-translated.md), `Proposed`: catalogues in the repo, no platform for now. A human accepts it at the `adr--review` gate. Its rules go into a new IDR, `docs/idr/viewer-texts.md`, written with the `idr` skill by the ticket that lands the code.

The library has no ADR of its own: it fails the gate's first test. The catalogues are i18next JSON, a format Weblate and other tools read, so replacing the library costs a mechanical change to the call sites, not a rewrite of the texts. It is recorded here.

## Approach

### 1. The library: `i18next` and `react-i18next`

Candidates, judged on: Vite and React 19, typed keys, plurals, a catalogue format Weblate reads.

- **i18next + react-i18next** (chosen): the catalogue is i18next JSON, a Weblate format. Keys are typed by augmenting `CustomTypeOptions` with the English catalogue, so a key absent from English is a type error. Plurals follow `Intl.PluralRules` (`_one`, `_other`, and `_many` for French). Needs no compiler plugin, so it fits Vite 8 and `@vitejs/plugin-react` unchanged. Both packages are devDependencies of the viewer, as its other React packages are (ADR-0011: inputs of the Vite build).
- **Lingui**: PO, macros and a compiler plugin to wire into the build, for a gain (extracted message ids) the CI check below gives anyway.
- **FormatJS**: ICU messages, no typed keys without extra tooling.
- **Paraglide**: compiled, typed functions, but its own message format, which Weblate does not read directly.

Not used: `i18next-browser-languagedetector` and lazy loading of catalogues. Detection is ten lines (below), and two catalogues of a few hundred texts are bundled.

### 2. The catalogues and the setup, in `packages/viewer/src/i18n/`

- `locales/en.json` is the source, `locales/fr.json` its translation: the current French wording moves there unchanged. One namespace, keys nested by area (`home.`, `feature.`, `project.`, `launch.`, `decisions.`, `common.`, `errors.`…), written in English, in `camelCase`. Interpolation is `{{name}}`; a count uses the plural suffixes.
- `languages.ts` lists the supported languages once: `{ id: 'en', name: 'English', catalogue }, { id: 'fr', name: 'Français', … }`. A language is added with a file and one line here (criterion 8's recipe). `SUPPORTED`, the `Language` type and the switcher read it.
- `detect.ts`: `detectLanguage(preferred: readonly string[], stored: string | null): Language`. The remembered choice wins; else the first of `navigator.languages` whose primary subtag (`fr-CA` → `fr`) is supported; else `en`. Pure, so it is unit-tested.
- `i18n.ts`: creates the i18next instance, bundled resources, `fallbackLng: 'en'`, `interpolation.escapeValue: false` (React escapes), `returnNull: false`; the language comes from `detectLanguage`. `main.tsx` imports it before rendering. It also declares `CustomTypeOptions`.
- `language.ts`, copied from `theme.ts`: `useLanguage()` returns `{ language, setLanguage }`, remembers the choice in `localStorage` under `language` (try/catch as the theme does; a stored value that is not supported is ignored) and keeps `<html lang>` equal to the language in an effect. `index.html` declares `lang="en"`, the source language, and no inline script: unlike the theme, a wrong `lang` for the first frame has no visible flash, and the page is drawn only after `i18n` is initialised synchronously.
- Intl objects take the language explicitly: `Intl.DateTimeFormat(language)`, `Intl.NumberFormat(language)`.

### 3. The switch, in `routes/__root.tsx`

A `LanguageSwitch` beside `ThemeSwitch` in the header, a `ToggleButtonGroup` of the `languages` entries (short labels `EN`, `FR`, each with `lang` set to its own language and an accessible name that is the language's own name). Choosing one calls `i18n.changeLanguage`; react-i18next re-renders the subscribed components, so route, scroll, filters and open drawers stay as they are. The header is on every page, the project page included.

### 4. Moving the texts, with the rule for every module

- **A component** calls `const { t } = useTranslation()` and writes `t('home.title')`. A plural is one key with `count`. Plurals written by hand (`handoff-view.tsx`, `log-panel.tsx`, `pipeline.tsx`, `features-table.tsx`, among others) become `_one`/`_other` keys. HeroUI's own texts follow through `I18nProvider locale={language}` from `react-aria-components` around the app (HeroUI is built on it), which also drives `<html lang>`-independent date and number pickers.
- **`format.ts`** stops hard-coding `fr-FR`, ` s`, `min`, `h`, `MB`, `GB`, `k tok`, `CPU`, `attend …` and `il y a …`: the units, the labels and the percent go through the catalogue (`common.units.*`) and dates and numbers through `Intl` with the language. The helpers that need either become the `useFormat()` hook, returning the same functions bound to the current language and `t` (the code style caps a function at two parameters, so the language is not a parameter). The decimal comma written by hand in `run/environment-line.ts` becomes `Intl.NumberFormat`.
- **A module that renders no component** (`run/notify.ts`, `done-toast.ts`, `derive.ts`, `launch-steps.ts`, `feature-label.ts`, `pipeline-label.ts`, `step-kinds.ts`, `standing.ts`…) either takes `t` as an argument when it runs at render time, or reads `i18n.t` of the instance when it runs on an event (a toast, a notification). A table of keys is `as const` with the key literals in it, never a key built by concatenation: the CI check below finds a key by its literal.
- **Page titles and the error pages** (`components/error-page.tsx`) use the same `t`; `document.title` is set from a key.
- **A text Bernard shows but did not write** (a handoff, a log line, a ticket title, a step name, a CLI refusal reason) is not translated.
- **Order**: the foundation ticket does the library, detection, switch, `format.ts` and one page (the home page, and its `Nouveau run` form, which #74 may change: whichever lands second moves its texts). The pages follow in tickets of their own, by area (feature, attempt and drawers, decisions, project, launches). The tickets are cut by the `tickets` step.

### 5. The CI check, `scripts/checks/viewer-texts.ts`, in `CHECK` of `scripts/checks/run.sh`

Runs without a browser, in the first group of checks, over `packages/viewer/src` and the two catalogues. It fails on:

- **a key missing from a language**: the catalogues are flattened, plural suffixes folded; a language must hold the plural categories its `Intl.PluralRules` names (English `one`, `other`; French `one`, `many`, `other`). A `{{variable}}` of a text absent from its translation, or the reverse, fails too. A key of the catalogue the type does not know fails `typecheck` already.
- **a key nothing uses**: a key (its plural base) whose quoted literal appears in no source file of `src`.
- **a text written straight into a component**: with the TypeScript compiler API, JSX text with a letter, and string literals in the attributes `aria-label`, `title`, `placeholder`, `label`, `description`, `alt`, `children` of the JSX, and a string with a space between letters in the `.ts` and `.tsx` of `src/run`, `src/components` and `format.ts` outside a `t(...)` call. The development bar, tests, `*.gen.ts`, class names and import paths are not looked at. Test fixtures aside, no allow-list file at first: a false positive is fixed in the check.

It has a unit test with a small catalogue per failure. It lands last (criterion 5 can only pass once no page keeps a text in its components), and `knip` stays green: the catalogues are JSON read by the script and the instance.

### 6. The CLI's dates, a ticket of their own

`packages/cli/src/status.ts` (`date.toLocaleString('fr-FR', …)`, line 256) and `packages/cli/src/session/session.ts` (`toLocaleTimeString('fr-FR')`, line 97) become one helper, `formatMinute(date)`: `YYYY-MM-DD HH:mm` in the machine's local time zone, the same format everywhere (`2026-12-23 14:05`). "Unambiguous and the same on every machine" is read as the format, not the zone: the zone is the reader's, as a `date` in a shell is. The log line of the session keeps seconds (`YYYY-MM-DD HH:mm:ss`). The unit tests set `TZ`. The viewer's `fr-FR` goes with the `format.ts` change, so `grep fr-FR packages/cli/src packages/viewer/src` is empty at the end (the French catalogue and a locale of the Intl, `fr`, are not `fr-FR`).

### 7. Tests

- The browser tests (`packages/viewer/test/*.int.test.ts`) and `screenshots/shoot.ts` already open pages with `locale: 'en-US'`. They move to one shared helper in `test/helpers.ts` that sets `locale: 'en'`, so no test depends on the machine's language, and they look for English text.
- One new browser test (`language.int.test.ts`): a context with `locale: 'fr-CA'` shows French and `<html lang="fr">`; a context with `de-DE` shows English; a click on the `FR`/`EN` switch changes the page text and `<html lang>` without a reload and keeps the route and the page's scroll; reloading keeps the remembered choice; a stored value that is not supported is ignored.
- Unit tests: `detect.test.ts`, the `format` helpers in both languages, the plural keys.

### 8. Docs

- `CONTRIBUTING.md`: a section _The viewer's texts_: add a text (a key in `en.json`, its translation in `fr.json`, `t('…')`, `pnpm check`), add a language (a catalogue file, a line in `languages.ts`, the plural categories the check asks for), and that a translator without Git sends a pull request until a platform is adopted (ADR-0083).
- Labels quoted in French become the English ones: `packages/viewer/README.md`, `docs/observability.md`, `docs/overlay/tracker.md`, `demo/scripts/started-by.ts`, `demo/scripts/started-by.sh`, `demo/scripts/stop.ts`, `demo/scripts/viewer.sh` (paths as listed by the ticket; `grep` the French the tickets finds in `docs/` and `demo/` too). The docs screenshots (`pnpm docs:screenshots`) are shot in English.
- `docs/idr/viewer-texts.md` (the `idr` skill): the catalogue format, the language list, the detection and the remembered choice, the check. `CONTEXT.md` and the glossary: no new term.

## Demo

`pnpm demo:viewer-languages` (`demo/scripts/viewer-languages.sh`, with a `.ts` that drives Playwright, as `demo:screenshots` does), listed under _What it shows_ in `demo/README.md` in the table _A human steps in_'s sibling, the viewer's one. Neither Coder nor a Claude token: it serves the viewer on the fixture runs, opens it with a `fr-CA` browser (French, `lang="fr"`), with `de-DE` (English), switches by the header (the text and the dates change, the page stays), reloads (the choice is remembered), and shot both. It fails when a claim is false. It is a part of `pnpm demo:screenshots` too: shots in English by default.

## Tickets, a refinement of the issue's sketch

1. Foundation: library, catalogues, detection, switch, `format.ts`, the home page, the browser test of the language, the shared test locale, the IDR.
2. The other pages, one ticket per area (they depend on 1 and run apart).
3. CI check and `CONTRIBUTING.md`, after every page.
4. Docs and demo (`pnpm demo:viewer-languages`), after 1; the demo's claims hold on the pages moved by then and the full set after 2.
5. The CLI's dates, depending on nothing.

One run delivers the feature, as the issue says.

## Acceptance criteria

1. **Every text in two languages**: the check of §5 (keys equal across languages, no text in a component) plus the browser test, which reads a page of every area in `fr` and `en`; the project page is a ticket of its own in 2.
2. **Detection**: `detect.test.ts` (`fr-CA` → `fr`, `de-DE` → `en`, empty → `en`, a stored choice first) and the browser test with three locales.
3. **Switch**: browser test (header on every page, no reload, route and scroll kept, choice remembered after a reload).
4. **Dates, numbers, plurals, `<html lang>`, HeroUI**: `format` unit tests in both languages, plural keys in the check, the browser test reads `lang` and a HeroUI text (a date picker or a close button's name) in French.
5. **CI**: `scripts/checks/viewer-texts.ts`, with a test per failure, in `scripts/checks/run.sh`.
6. **CLI dates**: unit tests of `formatMinute` under two `TZ`, `bernard status` output in its integration test, and `grep -r "fr-FR" packages/cli/src packages/viewer/src` empty.
7. **Browser tests in a fixed language**: the shared helper and the new `language.int.test.ts`.
8. **CONTRIBUTING.md**: the section of §8, which `pnpm check`'s `docs` check does not read; verified in review.
9. **Docs and demos quote English**: a `grep` of the French labels in the files listed in §8.
10. **Demo**: `pnpm demo:viewer-languages`, listed in `demo/README.md`; the `demos` check of `scripts/checks/demos.ts` verifies the listing.

## Decisions

- **ADR for the translation workflow, none for the library**: the first passes the gate, the second does not (see top).
- **No platform now**: ADR-0083. Hosted Weblate is the one to adopt at a third language or a first outside translator, so no `weblate.yml` and no config file is added.
- **i18next + react-i18next** over Lingui, FormatJS and Paraglide: JSON a platform reads, typed keys with no compiler plugin.
- **One namespace, both catalogues bundled**: a few hundred short texts, no lazy loading.
- **A language-agnostic URL**: the language is in `localStorage`, not in the route, as the theme is.
- **No inline script for `lang`**: `index.html` says `en`; the page waits for `i18n`, so the first draw has the right `lang`.
- **`useFormat()` instead of a locale parameter**: the style caps a function at two parameters.
- **CLI dates use the local zone**, minute resolution: the format is the same on every machine; the zone is the reader's. UTC would be the other reading, rejected because a status read next to a shell's `date` would disagree.
- **No allow-list in the text check** at first.
- **Where #74 and the desktop viewer (#138, #69) are concerned**: catalogues are plain JSON with no dependency on React, so a second interface can read them; the new-run form's texts move with whichever lands second.
