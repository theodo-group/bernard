# Docs, ADR, recipe and demo of the `docs-demo` graph

Graph: `ticket`, since the `docs-demo` graph is not declared until ticket 03 lands.
Depends on: 01-feature-paragraphs-slot, 02-verify-script, 03-docs-demo-graph.

## Goal

Document and show what tickets 01 to 03 add: the rule on demo scripts, the graph, the slot.

## Scope

- `CONTRIBUTING.md`: a subsection stating the rule on demo scripts: a demo script fails by itself when its claim is false and has no test of its own; a demo that needs Docker, Coder, a token or Chromium declares it in `needs` of the `write` handoff and is `not-run`, with the reason, where one is missing.
- `demo/README.md`: two entries under _What it shows_: the `docs-demo` graph (`pnpm demo:docs-demo`) and the `feature.paragraphs` slot.
- `demo/scripts/docs-demo.sh` (executable): draws `bernard pipeline --cwd .` and fails unless `verify` and `proofread` appear as lanes of one `review` state; runs `bernard sync --cwd demo/app` on a temp copy and fails unless the rendered `prepare` skill holds the app's **Migrations** paragraph. It `set -e`s and has no test of its own.
- `package.json`: `demo:docs-demo`.
- `docs/overlay/pipeline.md` and `docs/recipes/graphs.md`: a short recipe section on the `docs-demo` shape (a parallel step of a script and a read-only skill, whose failure goes to one writer, the ticket blocking on exhaustion).
- `docs/adr/`: a new ADR through the `adr` skill, for the slot and the graph's rules; it extends ADR-0066 and ADR-0052 and reverses no accepted one. `docs/idr/`: updated through the `idr` skill if a subject covers ticket graphs. `docs/glossary/`: an entry for the graph only if `work-units.md` lists the declared graphs.
- `packages/docs/`, `README.md`, `CONTEXT.md`: every mention `git grep` finds of the list of ticket graphs.

## Acceptance criteria

1. `CONTRIBUTING.md` states the rule on demo scripts, in the words of the _Why_ and with the closed enum of `needs`.
2. `pnpm demo:docs-demo` exits 0 on the repo, and exits non-zero when the drawing lacks a lane or the rendered demo app skill lacks its **Migrations** paragraph (checked by running it against a broken copy).
3. `demo/README.md` lists both entries under _What it shows_, and every demo script in `demo/scripts/` is still listed.
4. The new ADR follows the ADR format and does not edit an accepted ADR.
5. `pnpm check:docs`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm check:consumers` and `pnpm check:sync` pass, and the other demo scripts still pass.

## Out of scope

Shipping the graph in the core, and giving workspaces what the replay needs (Coder, a token).
