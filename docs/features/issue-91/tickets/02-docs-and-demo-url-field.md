# Document the URL link and show it in the demo

Graph: `ticket`
Depends on: 01

## Goal

Tell projects how to declare a URL field in a handoff and how the viewer shows it, and give the demo a handoff with one.

## Scope

- `docs/overlay/steps.md` (*Handoffs*): declare a URL field with `z.url({ protocol: /^https?$/ })`; the viewer links a value that is wholly an `http(s)` URL, whatever the field.
- `docs/observability.md`: the *Handoff* tab shows such a value as a link opening in a new tab; anything else stays text.
- `packages/viewer/README.md`: the same for the tab.
- `demo/app/.factory/pipelines.ts`: a URL field (`z.url({ protocol: /^https?$/ })`) added to a handoff of the demo's overlay, filled by the sessions from its `.describe()`; the replay's fixtures/scripts that answer that handoff, if any, carry a value.
- `demo/README.md`: list it under *What it shows*, in the entry on handoffs the overlay extends.
- Any file `git grep` finds that names the changed handoff (demo scripts, replay fixtures).

## Acceptance criteria

1. `docs/overlay/steps.md` contains `z.url({ protocol: /^https?$/ })`.
2. `docs/observability.md` and `packages/viewer/README.md` mention the link in the *Handoff* tab, new tab, and that other text stays text.
3. The demo's overlay handoff has a URL field that validates `https://…` and rejects `javascript:…` (schema test, or the config loader's tests still pass).
4. `demo/README.md` lists the URL field in *What it shows*.
5. Existing behaviour kept: the demo config loads, `pnpm demo:replay --handoffs` handoffs still validate, and the docs' other sections are untouched.

## Leaves out

Viewer code and tests (ticket 01), a `mergeRequest` field in the core's handoffs.
