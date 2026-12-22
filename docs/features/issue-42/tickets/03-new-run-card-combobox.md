# *Nouveau run* lists the tracker's issues

Goal: the *Feature* field is a searchable ComboBox of the tracker's open issues.

Depends on: 02-viewer-tracker-issues-action-and-api

## Scope
- `packages/viewer/src/api.ts`: `trackerIssuesQuery` (staleTime 60 s, no retry, no refocus refetch, no polling).
- `packages/viewer/src/components/new-run-card.tsx` (HeroUI `ComboBox`, custom values allowed).
- `packages/viewer/test/new-run-card.int.test.ts`.

## Acceptance criteria
1. Each item shows key, title and status; typing filters on key, title or status, ignoring case and accents (`refinement team`, an accented title word, a key).
2. Picking an issue fills the field with its key and launches nothing; *Lancer* then calls `startRun` with that key.
3. A free slug, or a key absent from the list, launches as before; *Repartir de zéro* on a tracked issue still works.
4. While the list loads the field accepts typing; on failure it remains a text field with the note «Liste des tickets indisponible» and no detail shown.
5. A partial list shows «Liste partielle : saisissez la clé d'un ticket absent».
6. With `tracker: false` the plain field renders and no request is made (also `pnpm dev:viewer`).
7. Freshness (fake timers): one fetch at mount, none on opening within a minute, one on opening after 61 s, no polling.

## Leaves out
Server, stubs, docs, launching several issues.
