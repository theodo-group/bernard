# Docs: viewer README and tracker overlay

Goal: document the list and the token permissions it needs.

Depends on: 01-tracker-open-port-and-adapters, 03-new-run-card-combobox

## Scope
- `packages/viewer/README.md` (*Nouveau run*, actions table, `GET /api/tracker-issues`).
- `docs/overlay/tracker.md`.
- Any file `git grep` finds describing the `Tracker` port methods or the viewer's actions.

## Acceptance criteria
1. The viewer README covers the list, search on key/title/status, what is left out, the 500 cap and partial note, freshness, the plain-field fallback.
2. `tracker.md` gives `open()` per tracker with the status shown and order table, and what each token must read (GitHub issues and board, Jira Browse Projects, Asana project tasks and sections).
3. Docs checks of the repo (links, lint) pass; no source change.

## Leaves out
Any ADR (none needed), code, demo.
