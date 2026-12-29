# CI checks the viewer's texts

Graph: ticket
Depends on: 01-viewer-i18n-foundation, 03-viewer-i18n-feature-pages, 04-viewer-i18n-attempts, 05-viewer-i18n-decisions, 06-viewer-i18n-project-page, 07-viewer-i18n-launches-and-errors

## Goal

`pnpm check` fails on a key missing from a language, a key nothing uses and a text written straight into a component (plan.md §5), and `CONTRIBUTING.md` says how to add a text or a language.

## Scope

- `scripts/checks/viewer-texts.ts` and its unit test; `scripts/checks/run.sh` (in `CHECK`, first group)
- `CONTRIBUTING.md`: section _The viewer's texts_ (add a text, add a language, a translator without Git sends a pull request until a platform is adopted, ADR-0083)
- `docs/idr/viewer-texts.md`: the check's rules
- Fix any text the check finds that earlier tickets missed, in `packages/viewer/src`

## Acceptance criteria

1. A key in `en.json` absent from `fr.json` (or the reverse) fails, naming the key (test).
2. A plural base lacking a category its `Intl.PluralRules` names (`one`, `many`, `other` for French) fails (test).
3. A `{{variable}}` present in one language and absent from the other fails (test).
4. A key whose literal appears in no source file under `src` fails (test).
5. JSX text with a letter, a literal in `aria-label`, `title`, `placeholder`, `label`, `description`, `alt` or `children`, and a string with a space between letters in `src/run`, `src/components` and `format.ts` outside `t(...)` each fail (test per case).
6. The dev bar, tests, `*.gen.ts`, class names and import paths do not fail (test).
7. The check passes on the repo, runs without a browser, and `knip` stays green.
8. `CONTRIBUTING.md` holds the two recipes; its commands work as written.
9. Kept: the other checks of `run.sh` keep running in the same order and pass.

## Leaves out

An allow-list file (none at first), any platform configuration.
