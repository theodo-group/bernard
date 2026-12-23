# Docs, IDR and demo of the Vertex credential mode

Graph: `ticket`. It writes `package.json` (the `demo:vertex` script), which the `docs-demo` graph may not.
Depends on: 01-vertex-credential-mode.

## Goal

A reader learns how to run Bernard on Vertex, on the local runner, and how to choose the models there; the demo shows the mode working.

## Scope

- `docs/overlay.md`, section _Choose the models_: Vertex, local runner only: the variables, `CLOUD_ML_REGION` (`global`, a multi-region `eu`/`us`, or a region), Claude 4.7+ and 5.x served on global or multi-region endpoints only, the default `opus` needing data sharing on Vertex so the models are pinned (`ANTHROPIC_DEFAULT_*_MODEL`, or `models.claudeCode` with full ids such as `claude-sonnet-5-5`), the check of each tier's model and the meaning of 403, 404 and 429, the model of auto mode's classifier (`CLAUDE_CODE_AUTO_MODE_MODEL`), Vertex winning over a token, and the Coder runner not supporting it (`--forward` sends the variable holding the key's path, not the file).
- `docs/overlay/runner.md` (_Which credentials the run uses_): one bullet pointing to it. `docs/recipes/maintenance.md` (the credential line): mention it.
- `docs/idr/decisions.md`: the rule (Vertex wins, one place decides, only `1` selects, never a prompt on Vertex), written with the `idr` skill.
- Every other file `git grep` finds that lists the credentials of the `claude-code` harness (`CLAUDE_CODE_OAUTH_TOKEN` in `README.md`, `CONTRIBUTING.md`, `docs/`) and would now be incomplete.
- Demo: `demo/scripts/vertex.sh` (executable) and `demo/scripts/vertex.ts`, `"demo:vertex"` in `package.json`, a row in `demo/README.md` under _What it shows_ ("Set up and maintain"). It needs no Coder and no token: a fake `claude` on the `PATH`, `claudeCodeCredentials` and `environment()` in a throwaway project, showing (a) Vertex set with an OAuth token and an API key too: the "uses Vertex, project …" and "not used" lines, the sessions' exports holding the Vertex variables and no token; (b) no project: the refusal; (c) a 404 for the `deep` model: the refusal; (d) a 429: the warning, and the run goes on. It exits non-zero when a claim is false.

## Acceptance criteria

1. `pnpm demo:vertex` exits 0 and prints the four cases; a changed claim (e.g. the fake answering 200 for `deep` in case c) makes it exit non-zero.
2. The docs state that Vertex runs on the local runner only, and list the variables the sessions get; each variable named in the docs is declared in `driver.ts` (or is the `VERTEX_REGION_*` family).
3. `demo/README.md` lists `demo:vertex`, and the existing demo rows and scripts are unchanged.
4. `pnpm lint` (shell and executable-bit checks included), `pnpm typecheck`, `pnpm test` and the docs site build pass, and no link of the docs breaks.

## Out of scope

Any change to the source under `packages/` other than what the demo script imports. The requester's check on their host with a pre-release (noted in the pull request).
