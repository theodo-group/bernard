# Vertex as a Claude Code credential, and the check of the project's models

Graph: `ticket`.
Depends on: none.

## Goal

On the local runner, `CLAUDE_CODE_USE_VERTEX=1` with `ANTHROPIC_VERTEX_PROJECT_ID` is a valid credential of the `claude-code` harness: the Vertex settings reach the step sessions, and the check before a run tries the project's own models.

## Scope

- `packages/harness-claude-code/src/driver.ts`: declare in `CLAUDE_CODE_ENV`, next to the two credentials, `CLAUDE_CODE_USE_VERTEX`, `ANTHROPIC_VERTEX_PROJECT_ID`, `CLOUD_ML_REGION`, `ANTHROPIC_VERTEX_BASE_URL`, `GOOGLE_APPLICATION_CREDENTIALS` (a path, not secret), `ANTHROPIC_DEFAULT_{OPUS,SONNET,HAIKU}_MODEL`, `CLAUDE_CODE_AUTO_MODE_MODEL`. Export `VERTEX_REGION_PREFIX`, `vertexRegions(source)` and `claudeCodeVariables(env)`; `ClaudeCodeEnv` gains `regions?`. `environment()` exports `claudeCodeVariables(options.env)` and its "no credential" error names `CLAUDE_CODE_USE_VERTEX` too. `sessionEnv` and the secret masking (the two secrets only) are unchanged.
- `packages/harness-claude-code/src/driver.test.ts`.
- `packages/cli/src/credentials.ts`: `claudeCodeCredentials` gets a first Vertex branch (only `1` selects), `CredentialsSetup` gets `models`, and `rejected` probes the models, not always `haiku` (see criteria). The saved-token file is only tested for presence on Vertex, never read.
- `packages/cli/src/harness.ts` and `packages/cli/src/commands/view.ts` (or wherever `view` builds the setup): pass `claudeCodeModels(config)` in the setup.
- `packages/cli/src/credentials.test.ts`, `packages/cli/test/harness-credentials.int.test.ts` (the fake `claude` answers per model and logs its `--model`, the time and its `setup-token` calls), and any test helper or other test that builds a `CredentialsSetup`.

## Acceptance criteria

1. With `CLAUDE_CODE_USE_VERTEX=1` and `ANTHROPIC_VERTEX_PROJECT_ID`, no token, no API key and no `prompt`, `claudeCodeCredentials` returns a credential and `say` receives `Claude Code sessions use Google Vertex AI, project <id>`; `run`, `resume` and `view` share this branch.
2. `environment()` exports each Vertex variable that is set, the `VERTEX_REGION_*` ones included, `GOOGLE_APPLICATION_CREDENTIALS`, the three model pins and `CLAUDE_CODE_AUTO_MODE_MODEL`; the unset ones are absent; an undeclared variable still stays out of the sessions (`sessionEnv` test unchanged).
3. `CLAUDE_CODE_USE_VERTEX=1` without a project throws `CredentialsError` naming `ANTHROPIC_VERTEX_PROJECT_ID`. `CLAUDE_CODE_USE_VERTEX=0`, `false` or empty is read as not set.
4. With an OAuth token, a saved token file (even mode 0644) or an API key also set, Vertex wins: `say` names each one left unused, the credential holds none of them, and the fake `claude` sees none.
5. On Vertex, the three tiers' models are probed at the same time (two tiers sharing a model are probed once); a 403, a 404 or a 401 throws `CredentialsError` with one line per refused model, `Vertex refuses <model> (<status>: <message>)`; `claude setup-token` is never called and no prompt is offered, even with a `prompt`; a 429 goes to `say` as `warning: Vertex answers 429 for <model>: <message>` and the credential is returned; any other answer lets the run go on.
6. Without Vertex, the check tries the project's `fast` model (set `models.fast`, the fake logs it) with one probe; with no `models`, `haiku`. A 401 or 403 still means the token is rejected, with the same flow as before (offer to replace at a terminal, refusal otherwise).
7. The existing credential behaviours stay: `CLAUDE_CODE_OAUTH_TOKEN`, a saved token and `ANTHROPIC_API_KEY` resolve in the same order, a token file readable by others is still refused, and without a TTY and without credential the error still says what to set (now naming Vertex too).
8. `pnpm test`, `pnpm test:int packages/cli/test/harness-credentials.int.test.ts`, `pnpm typecheck` and `pnpm lint` pass.

## Out of scope

The docs, the IDR and the demo (ticket 02). The Coder runner and Amazon Bedrock (#134).
