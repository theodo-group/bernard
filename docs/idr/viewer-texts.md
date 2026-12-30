# The viewer's texts

How the run viewer keeps its texts in English and French, picks the language of the page and words dates, numbers and units in it.

- **A project configures it in**: nothing: the reader picks the language in the viewer's header.
- **Its words**: [the pipeline's glossary](../glossary/pipeline.md).

## The catalogues

- One catalogue per language, in the repo, split into the files of `src/i18n/locales/<language>/`: no translation platform (ADR-0083).
- English is the source: a text is written in `en/` first, and `fr/` holds its translation (ADR-0083).
- Each language has the same files: `common`, `home`, `launch`, `run`, `feature`, `attempt` and `project`. A file holds one or more whole areas, the top-level keys, and has at most 300 lines.
- `src/i18n/locales/<language>.ts` merges the files of a language into its catalogue: a file added is imported there, in every language.
- The format is i18next JSON, one namespace, keys nested by area (`common.`, `root.`, `home.`, `launch.`, `newRun.`, `decisions.`, `notify.`, `run.`…), written in English in `camelCase`.
- A variable is `{{name}}`. A count is one key with the plural suffixes its language's `Intl.PluralRules` names: `_one`, `_other` in English, `_one`, `_many`, `_other` in French.
- Markup in a text is a named tag, `<code>…</code>`, rendered with `Trans` and its `components`.
- Both catalogues are bundled: no lazy loading.
- The keys are typed by the English catalogue (`CustomTypeOptions` in `i18n.ts`): a key absent from `en/` fails `pnpm typecheck`, and so does an area absent from another language's catalogue.
- A key is written as a literal, never built by concatenation: a table of keys is `as const` with each key in it.
- A text Bernard shows but did not write, a handoff, a log line, a ticket title, a step name, a refusal's reason, is not translated.
- A filter keeps ids, never texts: its labels come from keys when it renders, so a filter picked holds across a language switch (the log's kinds `text`, `failed`, `subagents`).

## The languages

- `LANGUAGES` of `languages.ts` lists each supported language once: its id, its own name and its catalogue. `SUPPORTED`, the `Language` type and the switch read it.
- A language is added with its folder of files, the module that merges them and one line in `LANGUAGES`.

## The language of the page

| Order | Source | Kept when |
|---|---|---|
| 1 | `localStorage` key `language`, the reader's choice | it is a supported language |
| 2 | `navigator.languages`, in order | its primary subtag (`fr-CA` → `fr`) is supported |
| 3 | English | always |

- `detectLanguage` is pure; outside a browser it reads no browser language, so the unit tests run in English.
- The i18next instance is initialised synchronously before the first render, from `main.tsx`; `fallbackLng` is `en`.
- `index.html` declares `lang="en"` and runs no script for the language; `useLanguage()` keeps `<html lang>` equal to the language in an effect.
- The header's `LanguageSwitch`, beside the theme switch, is on every page: one toggle per language, labelled `EN`, `FR`, named by the language's own name, with `lang` set to it.
- Picking a language remembers it under `language`, then `i18n.changeLanguage` re-renders the subscribed components: the route, the scroll, the filters and the open drawers stay.
- A language the reader never picked is not remembered: the browser's still decides.
- `I18nProvider locale={language}` of `react-aria-components` wraps the app, so HeroUI's own texts follow.
- The language is not in the URL.
- `document.title` comes from `root.title`, set in a layout effect so that a page's own title wins: a run's page names its status or its steps in flight, in the page's language.

## Dates, numbers and units

- No locale is written in the code: `Intl` objects take the page's language.
- `formatFor(language)` returns, built once per language, the formats of a language: `clock`, `day`, `dateAndTime`, `duration`, `durationOfMs`, `percent`, `money`, `aiCredits`, `tokens`, `cpuTime`, `memory`, `peakMemory`, `activityLabel`. Units and labels come from `common.units.*` and `common.activity.*`.
- A component calls `useFormat()`, which renders it again when the language changes.
- `NONE`, `orNone`, `utcDayOf`, `utcMinuteOf` and `useNow` are the same in every language.

## Modules that render no component

- A module that runs at render time takes `t`, the `Language` or the `Format` of the caller's `useFormat()` as an argument: `startedByLabel(startedBy, t)`, `runEnvironmentLine(run, language)`, `usageLabel(usage, format)`.
- A module that runs on an event, a toast or a notification, reads the i18n instance with `i18n.t`.

## Tests

- The browser tests open a page with `newPage` of `test/helpers.ts`: locale `en`, time zone UTC. `screenshots/shoot.ts` shoots in `en-US`.
- `test/pages/language.int.test.ts` opens pages with other locales.

## The check

`pnpm check viewer-texts` reads the catalogues and `src/`, without a browser, and fails on:

| Finding | Rule |
|---|---|
| A key missing from a language | Each catalogue holds the same keys, plural suffixes folded into their base. |
| A plural form missing | A plural base holds each category its language's `Intl.PluralRules` names: `one`, `other` in English, `one`, `many`, `other` in French. |
| A variable missing | A key's `{{variables}}` are the same in each language; a plural's are those of all its forms. |
| A file too long | A file of a catalogue has at most 300 lines. |
| An area in two files | An area is whole in one file of its language: merging would drop one of the two. |
| A straight apostrophe | A text writes `’`, never `'`. |
| A key nothing uses | A key's base is quoted, `'…'`, `"…"` or `` `…` ``, in a `.ts` or `.tsx` of `src/` that is not a test. |
| A text written in a component | See the list below. |

- A text written in a component is JSX text with a letter, a literal in `aria-label`, `title`, `placeholder`, `label`, `description`, `alt` or `children`, or a string with a space between letters in `src/run/`, `src/components/` and `src/format.ts`.
- A literal of an attribute or a JSX child is the value itself, both branches of a `?:`, both sides of `||`, `??` and `+`, and the right side of `&&`.
- It does not look inside a `t(…)` or `i18n.t(…)` call.
- It does not look at: `dev/` (the development bar), tests, `*.gen.ts`, `className` and `class`, imports and exports, and the message of a `new Error(…)`.
- It does not count as a text: a file name (`progress.log`), a class list (each word a utility class), and an id: a property name, a literal type, a `case`, an index, and a side of `===`, `!==`, `==` or `!=`.
- No allow-list: a false positive is fixed in the check.
- The commit hook runs it only for a commit that touches `packages/viewer/` or the check; `pnpm check` and CI always do.

## Where it lives

- `packages/viewer/src/i18n/locales/`: the catalogues, a folder of files and the module that merges them per language.
- `packages/viewer/src/i18n/languages.ts`: the language list.
- `packages/viewer/src/i18n/detect.ts`: the detection.
- `packages/viewer/src/i18n/i18n.ts`: the instance, the typed keys, the remembered choice's key.
- `packages/viewer/src/i18n/language.ts`: `useLanguage()`.
- `packages/viewer/src/main.tsx`: the initialisation and `I18nProvider`.
- `packages/viewer/src/routes/__root.tsx`: `LanguageSwitch`, the page title.
- `scripts/checks/viewer-texts.ts`: the check, in `CHECK` of `scripts/checks/run.sh`.
- `packages/viewer/src/format-for.ts`: `formatFor`, memoized per language. `packages/viewer/src/format.ts`: `useFormat`.

## Decisions

- [ADR-0083](../adr/0083-how-the-viewers-texts-are-translated.md): catalogues in the repo, English first, no platform for now.
