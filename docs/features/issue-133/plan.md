# Support Google Vertex AI as a Claude Code credential

No ADR: the choice (Vertex wins over a token, one place decides) is a rule of how the factory is built, so it goes in the IDR `docs/idr/decisions.md` with the `idr` skill when the code lands, not in a decision with alternatives worth a log.

## Approach

Vertex is a third credential of the `claude-code` harness, on the local runner only (the Coder runner is #134). It is chosen when `CLAUDE_CODE_USE_VERTEX=1`; it then replaces the token, the saved token and the API key.

### 1. The variables, in `packages/harness-claude-code/src/driver.ts`

- `CLAUDE_CODE_ENV` keeps the two credentials and declares the Vertex variables next to them (non-secret, except none: `GOOGLE_APPLICATION_CREDENTIALS` holds a path, not a key, so `secret: false`):
  `CLAUDE_CODE_USE_VERTEX`, `ANTHROPIC_VERTEX_PROJECT_ID`, `CLOUD_ML_REGION`, `ANTHROPIC_VERTEX_BASE_URL`, `GOOGLE_APPLICATION_CREDENTIALS`, `ANTHROPIC_DEFAULT_OPUS_MODEL`, `ANTHROPIC_DEFAULT_SONNET_MODEL`, `ANTHROPIC_DEFAULT_HAIKU_MODEL`, `CLAUDE_CODE_AUTO_MODE_MODEL`.
- `VERTEX_REGION_*` is a family of names that `EnvSpec` cannot declare. Choice: do not generalise `EnvSpec` (every reader of it would handle a prefix). The driver exports `VERTEX_REGION_PREFIX`, `vertexRegions(source)` (every non-empty variable of the source that starts with it) and `claudeCodeVariables(env)` (the spec's variables plus the regions). `ClaudeCodeEnv` becomes `EnvOf<typeof CLAUDE_CODE_ENV> & { regions?: Record<string, string> }`.
- `environment()` exports `claudeCodeVariables(options.env)`; with none it throws as today, the message naming Vertex too (`set CLAUDE_CODE_OAUTH_TOKEN, ANTHROPIC_API_KEY or CLAUDE_CODE_USE_VERTEX …`). Only the declared variables reach the sessions: `sessionEnv` is unchanged, the sessions' script exports the driver's output, and `HOME` already reaches the session for Google's default login (`~/.config/gcloud`).
- `secretsOf(CLAUDE_CODE_ENV, env)` in `harness.ts` and `factorySecrets` keep masking the two secrets only.

### 2. The choice, in `claudeCodeCredentials` (`packages/cli/src/credentials.ts`)

`run`, `resume` and `view` already share it (`harnessOf`, `harnessCredentials`). New first branch:

- `CLAUDE_CODE_USE_VERTEX` is `1` (a non-empty other value, `0` or `false` included, is read as not set: only `1` selects, as Claude Code does): require `ANTHROPIC_VERTEX_PROJECT_ID`, else throw `CredentialsError` `CLAUDE_CODE_USE_VERTEX=1 needs ANTHROPIC_VERTEX_PROJECT_ID`.
- Say, once, `Claude Code sessions use Google Vertex AI, project <id>` and, when set, `; <name> is set too and not used` for the OAuth token, the saved token (by its file) and the API key. They are not in the returned credential, so never exported.
- The credential returned is the Vertex variables set, plus the regions.
- The check is run unless `setup.checked` (same rule as a token), without a prompt ever: no `claude setup-token`, no pasted token, no offer to save. `view` goes through the same branch, so with Vertex it asks nothing.
- The saved-token file is not read for its content when Vertex is chosen (a mode-0644 file must not block a Vertex run), but its presence is reported as unused: `existsSync` only.

### 3. The check, `rejected` (and `claudeCodeModels`)

- `rejected` takes the models to try, `claudeCodeModels(config)` of the project (`fast`, `balanced`, `deep`), replacing the hard-coded `haiku`. `claudeCodeCredentials(setup)` gains the models in `CredentialsSetup` (`models?: Partial<Record<ModelTier, string>>`; `harnessOf` passes `claudeCodeModels(config)`; `view` passes it too; the tests' default is the default models). Default (no Vertex): only the `fast` model, one probe, same rejection rules (401, 403) as today. This is the whole of criterion 6.
- With Vertex: the probes of the three tiers run at the same time (`Promise.all`, deduplicated when two tiers share a model). The machine's environment without the other credentials, plus the Vertex variables, as today.
- Result per probe: `{ model, status, message }`. 403 and 404 refuse the run: `CredentialsError` `Vertex refuses <model> (<status>: <message>)`, one line per refused model, never `claude setup-token` and never a prompt even at a terminal. 429 goes to `setup.say` as `warning: Vertex answers 429 for <model>: <message>` and the run goes on. 401 on Vertex refuses as 403 does (the key is wrong). Anything else (no `claude`, unparsable answer) lets the run go on, as today.
- Without Vertex a probe's 403 still means the token is rejected; unchanged flow (`useCurrent`).

### 4. Docs

- `docs/overlay.md` (_Choose the models_): the section on Vertex, local runner only: the variables, `CLOUD_ML_REGION` (`global`, a multi-region `eu`/`us`, or a region), that Claude 4.7+ and 5.x are served on global or multi-region endpoints only, that the default `opus` alias needs data sharing on Vertex so the models are pinned (`ANTHROPIC_DEFAULT_*_MODEL` or `models.claudeCode` with full ids such as `claude-sonnet-5-5`), that the check tries each tier's model and what 403/404/429 mean, that auto mode's classifier needs a model the project can use (`CLAUDE_CODE_AUTO_MODE_MODEL`), that Vertex wins over a token, and that the Coder runner does not support it (`--forward` sends only the variable that holds the key's path, not the file).
- `docs/overlay/runner.md` (_Which credentials the run uses_): one bullet pointing to it. `docs/recipes/maintenance.md` line 27: mention it.
- `CONTEXT.md` / glossary: no new term (credential, harness exist). IDR: add the rule with the `idr` skill.

## Files

- `packages/harness-claude-code/src/driver.ts` (+ `driver.test.ts`: exports the Vertex variables and regions, nothing else; the new error).
- `packages/cli/src/credentials.ts`, `harness.ts`, `view.ts` (models passed to the setup), `credentials.test.ts`.
- `packages/cli/test/harness-credentials.int.test.ts`: the fake `claude` answers per model and per Vertex variables.
- `docs/overlay.md`, `docs/overlay/runner.md`, `docs/recipes/maintenance.md`, `docs/idr/decisions.md`.
- Demo: `demo/scripts/vertex.sh` + `demo/scripts/vertex.ts`, `pnpm demo:vertex` in `package.json`, a row under _What it shows_ in `demo/README.md` ("Set up and maintain").

## Demo

`pnpm demo:vertex`: needs neither Coder nor a token. It puts a fake `claude` on the PATH, and runs `claudeCodeCredentials` and the driver's `environment()` in a throwaway project with: (a) Vertex set with an OAuth token and API key too: prints the "uses Vertex, project …, not used" lines and that the sessions' exports hold the Vertex variables and no token; (b) no project: prints the refusal; (c) a fake that answers 404 for the `deep` model: prints the refusal; (d) 429: prints the warning and goes on. It fails when one claim is false.

## Decisions

- No ADR (see top); IDR instead.
- Region family: helper in the driver, not a generalised `EnvSpec`.
- Only `CLAUDE_CODE_USE_VERTEX=1` selects Vertex.
- Probes at a terminal on Vertex never prompt; a refusal is a `CredentialsError`.
- The check takes models through `CredentialsSetup`, so `view` and `run` try the same models.
- Duplicate models across tiers are probed once.

## Acceptance criteria: how each is checked

1. Starts with no token, key or prompt, says Vertex and the project: int test with `prompt` undefined and a fake `claude`; `say` captured; `view` path via `harnessCredentials`. Demo (a).
2. Sessions get the set variables: `driver.test.ts` (`environment()` holds each declared variable, the regions, `GOOGLE_APPLICATION_CREDENTIALS`, the pins, `CLAUDE_CODE_AUTO_MODE_MODEL`; unset ones absent; a `sessionEnv` test that an undeclared variable stays out is unchanged).
3. No project refused naming the variable: unit test in `credentials.test.ts`.
4. Vertex wins, says which is unused, passes none: int tests with each of OAuth token, saved token, API key; the result holds none of them and the fake sees none.
5. Per-tier concurrent probes: fake `claude` logging its `--model` and the time; a test that 403 and 404 refuse with the model and message and no `setup-token` call in the log (even with a prompt); 429 warns and returns the credential.
6. Without Vertex the check tries the project's `fast` model: int test with `models.fast` set, the fake logs the model; the default stays `haiku`.
7. The requester's test on their host with a pre-release: not testable here; noted in the pull request.
