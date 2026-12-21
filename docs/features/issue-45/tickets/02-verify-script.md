# The `verify` script and its test

Graph: `ticket`.
Depends on: none.

## Goal

A script for the `verify` lane: it runs the checks, then each demo the `write` handoff declares, never stops at a failure, and records one result per check and demo.

## Scope

- `.factory/scripts/verify`: executable, `#!/usr/bin/env node`, plain JavaScript with no dependency (`.factory/package.json` is `"type": "module"`). It exports `verify({ env, run, ... })` with the environment and process runner injected, and keeps the entry point at the bottom.
  1. Reads `BERNARD_REQUEST` and `BERNARD_HANDOFF_DIR`.
  2. Finds the latest `write` handoff of the ticket: the sibling `write-<n>` directory of `handoffDir` with the highest `n`. A missing or invalid one is a `failed` result on a pseudo check `write handoff`, not a crash.
  3. Checks: each backticked span starting with `pnpm ` and holding no `<` in `.factory/slots/checks.command.md`. It fails loudly when it finds none.
  4. Demos: one after the other, in order. One probe per name of the closed enum decides `not-run`, with the reason `needs <need>: <why>`, and the demo is not run: `docker` (`docker info` exits 0), `coder` (CLI on PATH and `coder whoami` exits 0), `claude-token` (`CLAUDE_CODE_OAUTH_TOKEN` set, not empty), `copilot-token` (`COPILOT_GITHUB_TOKEN` set, not empty), `chromium` (Playwright's Chromium installed).
  5. Runs every check and demo even after a failure, appending output to the attempt's log.
  6. Writes `result.json` to `BERNARD_HANDOFF_DIR`: `{ failureClass: 'verify-red' (on failure only), error (names the failed ones), handoff: { results: [{ kind: 'check' | 'demo', name, state: 'passed' | 'failed' | 'not-run', reason? }] } }`. Exits `0` when no result is `failed`, `1` otherwise.
- `packages/cli/test/verify-script.int.test.ts`: spawns the script on fakes (temp directory with a `checks.command.md`, a fake `pnpm` on `PATH`, demo commands as shell scripts, a `write-1/handoff.json`, a `BERNARD_REQUEST`, a `PATH` without `docker`).
- If `pnpm test:int` or `knip`/`lint-shell` configs need a line for the new file, that line.

## Acceptance criteria

1. A red check: the demos still run, the exit is `1`, `result.json` has the check `failed` and every demo's result.
2. A failing demo followed by a passing one: the second runs and is `passed`, the exit is `1`, and the checks' results are in the handoff.
3. A demo with `needs: ['docker']` and no `docker` on `PATH`: state `not-run` with its reason, its command never executed (a marker file stays absent), the exit `0`, the handoff names it.
4. A missing or invalid `write` handoff yields a `failed` `write handoff` result, exit `1`, no crash.
5. A `checks.command.md` with no `pnpm` command fails loudly; the `<file-path>` placeholder form is ignored.
6. `pnpm test:int packages/cli/test/verify-script.int.test.ts`, `pnpm lint` (including the shell and executable-bit checks), `pnpm typecheck`, `pnpm test` and `pnpm check:consumers` pass, and the existing `scripts/int-tests.sh` behaviour is unchanged.

## Out of scope

Declaring the step in `.factory/pipelines.ts`, the `write` handoff schema and the skills (ticket 03). The test of the `needs` enum typo belongs to the schema, in ticket 03.
