# 5. Docs and demo of the `viewer` graph

Graph: `ticket` (it adds a `pnpm demo:viewer-graph` script to `package.json`). Depends on: 02-screenshots-script, 04-viewer-graph.

## Goal
Document the `viewer` graph and show it in the demo.

## Scope
- `docs/github.md`: the `assets/pr-<n>` line becomes ``assets/<feature>``: the screenshots of the viewer's tickets, `<ticket>/<shot>.png`, which the feature's pull request description shows, pushed by the `screenshots` step of the `viewer` graph (`.factory/scripts/screenshots`). Every file `git grep "assets/pr-"` finds outside the accepted ADRs.
- `docs/recipes/graphs.md`: a section on the `viewer` graph next to `docs-demo`: the lanes, why a UI review, the price (an exhausted review blocks, `code-review` no longer merges on exhaustion), the shape of `shots`.
- `demo/scripts/viewer-graph.sh`, `package.json` (`demo:viewer-graph`), `demo/README.md` under _What it shows_.
- `README.md` / `packages/docs/**` where they list the graphs.

## Acceptance criteria
1. `pnpm demo:viewer-graph` prints both graph descriptions, draws the graph with `bernard pipeline --cwd .` and fails unless `code-review` and `ui-review` are lanes of one `review` state and `screenshots` follows it.
2. The demo runs the integration test of the `screenshots` script on a bare local `origin`, without Chromium, Coder or a token.
3. The demo fails if `.factory/slots`/the rendered `prepare` lack the `feature.screenshots` text, or if `docs/github.md` mentions `assets/pr-`.
4. `demo/README.md` lists the script under _What it shows_; existing demo scripts keep passing.
5. `pnpm check:sync` and the docs build pass.

## Out of scope
Changing the graph or the script; an ADR (the plan's decisions are IDR-level: update `docs/idr/` where a rule about graphs or `assets/` is stated).
