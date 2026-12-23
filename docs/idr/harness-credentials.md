# A harness's credentials

Which credential the sessions of a harness run with, how it is checked before a run, and what reaches the sessions.

- **A project configures it in**: [Run on Google Vertex AI](../overlay.md#run-on-google-vertex-ai), [Which credentials the run uses](../overlay/runner.md).
- **Its words**: [the pipeline's glossary](../glossary/pipeline.md).

## The choice

- One place decides a Claude Code credential, `claudeCodeCredentials`: `run`, `resume` and `view` go through it, with the project's models.
- The order is Google Vertex AI, then `CLAUDE_CODE_OAUTH_TOKEN`, then the saved token, then `ANTHROPIC_API_KEY`. The first one set is the only one returned.
- Only `CLAUDE_CODE_USE_VERTEX=1` selects Vertex; any other value reads as not set. Vertex without `ANTHROPIC_VERTEX_PROJECT_ID` is a `CredentialsError`.
- Vertex wins over a token or a key set too: each is said unused, and none is returned. The saved token's file is only tested for presence then, never read.
- A Copilot credential is `COPILOT_GITHUB_TOKEN`, `GH_TOKEN` or `GITHUB_TOKEN`, else the `gh` CLI's token.

## The check

- Unless the setup is `checked`, a one-turn `claude -p` session tries the credential, in the machine's environment without the other Claude Code variables.
- A token or a key is tried on the `fast` model. A 401 or 403 rejects it: at a terminal, `claude setup-token` and a pasted token, which can be saved; without one, a `CredentialsError`.
- On Vertex, the model of each tier is tried at once, each distinct model once. A 401, 403 or 404 is a `CredentialsError`, one line per refused model. A 429 is a warning, and the run goes on.
- Vertex never prompts, at a terminal or not.
- A probe that cannot tell, such as without a local `claude` or with an answer that does not parse, lets the run go on.

## What reaches the sessions

- The driver exports the variables `CLAUDE_CODE_ENV` declares that are set, plus every `VERTEX_REGION_*` one, which `EnvSpec` cannot declare.
- On the local runner, a session gets these beside a fixed list of the machine's variables, `HOME` among them, and the forges' sign-in: no other variable reaches it.
- A session with neither token, key nor `CLAUDE_CODE_USE_VERTEX=1` is refused before it starts.
- Only the token and the key are secrets, masked in what the factory commits; the Vertex variables, `GOOGLE_APPLICATION_CREDENTIALS` included, hold no secret (ADR-0042).
- Vertex runs on the local runner only: a forwarded `GOOGLE_APPLICATION_CREDENTIALS` holds a path, not the key file.

## Where it lives

- `packages/cli/src/credentials/credentials.ts`: the choice, the check's rules and the prompts.
- `packages/cli/src/credentials/claude-probe.ts`: the one-turn session and its environment.
- `packages/cli/src/credentials/harness.ts`, `packages/cli/src/viewer/view.ts`: the setup with the project's models.
- `packages/harness-claude-code/src/driver.ts`: `CLAUDE_CODE_ENV`, the regions and what the sessions get.
- `packages/cli/src/adapters/local/session-env.ts`: the machine's variables a local session keeps.

## Decisions

- [ADR-0042](../adr/0042-how-secrets-are-kept-out-of-committed-records.md): secrets kept out of committed records.
