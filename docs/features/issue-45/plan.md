# Plan: a `docs-demo` graph for docs and demo tickets

Source: issue #45. Branch `feat/issue-45`.

## Approach

Add a `docs-demo` ticket graph to the `feature` pipeline of `.factory/pipelines.ts`. Everything it needs is in the config already: a parallel step with lanes (ADR-0066), a command step that runs a script (ADR-0052), `BLOCK` as the default `onExhausted`, and the failures of every failed lane in the request of the step they route to. Only one slot is new core code.

```
write ──▶ review ─┬─ verify     script, scope tmp/**, packages/docs/.vitepress/.temp/**
  ▲               └─ proofread  skill, no scope: read-only
  └── onFail ─────┘ onPass ──▶ merge ──▶ DONE
```

The graph:

```ts
'docs-demo': {
  description: '...',
  start: 'write',
  steps: {
    write: { onPass: 'review', model: 'deep' },
    review: { parallel: ['verify', 'proofread'], onPass: 'merge', onFail: 'write' },
    verify: { script: 'verify' },
    proofread: { model: 'deep' },
    merge: { segment: 'merge', exits: { merged: 'DONE' } },
  },
}
```

No `onExhausted` on `review`: the default is `BLOCK`, so a ticket whose failure budget runs out blocks, and never merges. `onFail` is a single step, so a failure of either lane routes to `write`, and the request of `write` carries the failure of each failed lane in `failures` (ADR-0066). `packages/orchestrator/test/parallel.test.ts` already covers that (criterion 5).

## Files and modules

### `.factory/pipelines.ts`

- **`docs-demo` graph** in `delivery.graphs`, as above.
- **Descriptions.**
  - `docs-demo`: "A change only to documentation or the demo: the files its `write` step may write (`docs/**`, `demo/**`, the root Markdown files, package READMEs, `packages/docs/**`, `package.json`), with no other source and no test. A ticket that also changes other source goes through `ticket`."
  - `ticket`: narrowed to "A change to source or tests, with the docs and demo that go with it."
  - The `tickets` skill routes by these descriptions (ADR-0065), so a ticket that mixes docs with other source must read as `ticket`'s.
- **Scopes.** `scopes` is keyed by step name, shared by every graph:
  - `write`: `docs/**`, `demo/**`, `README.md`, `CONTEXT.md`, `CONTRIBUTING.md`, `CLAUDE.md`, `packages/*/README.md`, `packages/docs/**`, `package.json`. Root Markdown files are listed one by one, as `sources` does, so no new root Markdown file slips in unseen. `CLAUDE.md` is included, since the root Markdown files are all in the rule.
  - `verify`: `['tmp/**', 'packages/docs/.vitepress/.temp/**']`, the scope `validate` has today, since the checks write there. A demo script that writes elsewhere is restored and fails the step, which is the right outcome.
  - `proofread`: none, so it is read-only. The load refuses lanes whose scopes overlap: `verify` and `proofread` do not.
- **Handoffs.** Add two to `handoffs`, which also means no `verify` entry: a script step takes no handoff schema, and the load refuses an entry no step answers with.
  - `write`:
    - `demos: [{ command: string, proves: string, needs: Need[] }]`. `Need` is `z.enum(['docker', 'coder', 'claude-token', 'copilot-token', 'chromium'])`, so a typo fails the schema. The array is empty for a docs-only ticket.
    - `answers`: `[{ from: string, finding: int, verdict: 'fixed' | 'contested' (+ proof) }]`. `from` is the `handoffDir` of the failure that holds the finding, and `finding` its position in that handoff's `findings` (proofread) or `results` (verify, the failed one). So there is one verdict per finding of each failed lane, in the style of the `config` handoff (`fixed`, or `contested` with a `proof`). The first attempt has `answers: []`.
  - `proofread`: `findings: [{ file, line?, severity: 'blocking' | 'major' | 'minor', summary, evidence }]`, `[]` when it passes. A non-empty list with a blocking or major finding fails the lane: the skill's `result` decides, as the code review's does. Decision: a `proofread` with only `minor` findings passes and the findings stay in the record. The core `code-review` handoff is not reused: its findings carry a reviewer and a category the docs lane has no use for.

### `.factory/skills/write/SKILL.md`

`disable-model-invocation: true`, in the style of `.factory/skills/config`.

1. On the first attempt, start from the feature's diff (`git diff origin/<baseBranch>...HEAD`, plus the ticket). Find every mention of what changed (`grep` over `docs/`, `demo/`, the root Markdown files, package READMEs, `packages/docs/`, the ADRs, the glossary, `CONTEXT.md`) and update the docs, the glossary, the demo. An accepted ADR is never edited. A decision that reverses one is a new ADR through the `adr` skill.
2. On a retry, read `handoff.json` in the `handoffDir` of each entry of the request's `failures`, and answer each finding in `answers`.
3. List the demos the ticket adds or changes in `demos`. Each demo script fails by itself when its claim is false (`set -e`, an explicit `exit 1` on a wrong output) and has no test of its own: `proves` says the claim, `needs` the environment it cannot run without.
4. Stay inside the `writeScope`. Anything else is a ticket for `ticket`: say so in an open question rather than touch it. Do not commit.

### `.factory/skills/proofread/SKILL.md`

Read-only. It reads the diff and the latest `write` handoff (the `write-<n>` directory next to its `handoffDir` with the highest `n`), and runs no check and no demo. It judges:

- are the docs true to the code;
- is a mention of what changed stale or missing (the docs, the glossary's terms and their `_Avoid_` words, the demo's README);
- could a demo script pass while its claim is false (a missing `set -e`, a `grep` that matches its own echo, an assertion on the wrong output).

Its handoff is `findings`.

### `.factory/scripts/verify`

Executable, `#!/usr/bin/env node`. `.factory/package.json` is `"type": "module"`, so the extensionless file is read as an ES module. It is plain JavaScript with no dependency. Decision: not bash, because it builds a JSON `result.json` and parses a handoff. `scripts/lint-shell.sh` only lints shell shebangs and checks the executable bit.

What it does:

1. Read `BERNARD_REQUEST` (the request holds `feature`, `ticket`, `handoffDir`) and `BERNARD_HANDOFF_DIR`.
2. Find the latest `write` handoff of the ticket: the sibling `write-<n>` directory of `handoffDir` with the highest `n`, its `handoff.json`. Its `demos` are the demos to run. A missing or invalid `write` handoff is a result `failed` on a pseudo check named `write handoff`, not a crash.
3. **Checks.** Read `.factory/slots/checks.command.md` and take each backticked span that starts with `pnpm ` and holds no `<`. The `<file-path>` form in that slot is a placeholder, so it drops out. Decision: parsing the prose is as fragile as the ticket says, so the script fails loudly when it finds no command. The harness already runs the full checks in `validate`, so that sentence of the slot stays for `validate`'s skill and `verify` is the single other consumer.
4. **Demos.** One at a time, in order. For each `need`, a probe decides `not-run`. A demo whose probe fails is `not-run`, with the reason `needs <need>: <why>`, and is not run. The probes, one per name of the enum:
   - `docker`: `docker info` exits 0.
   - `coder`: the `coder` CLI is on PATH and `coder whoami` exits 0.
   - `claude-token`: `CLAUDE_CODE_OAUTH_TOKEN` is set and not empty.
   - `copilot-token`: `COPILOT_GITHUB_TOKEN` is set and not empty.
   - `chromium`: Playwright's Chromium is installed (`playwright` resolves an executable path, tested with `node -e`, or `PLAYWRIGHT_BROWSERS_PATH` holds one).
5. It never stops at a failure: every check and every demo runs, each with its output appended to the attempt's log (standard output and error).
6. Write `result.json` to `BERNARD_HANDOFF_DIR`: `{ failureClass: 'verify-red' (only on failure), error, handoff: { results: [{ kind: 'check' | 'demo', name, state: 'passed' | 'failed' | 'not-run', reason? }] } }`. `error` names the failed ones. Exit `0` when no result is `failed`, and `1` otherwise. A `not-run` never fails the ticket (criterion 4).
7. Timeout: the step takes `timeout: '30m'`, since a demo can be long. Per command, no timeout of its own: the step's kills the group.

The probes and the commands run through `child_process`, with the environment injected as a parameter of an exported `verify({ env, run, ... })` function, so the test can use fakes without the real tools. The file keeps the entry point at the bottom (`if (import.meta.url === ...)`).

### The core `prepare` skill: the new slot

- `core/skills/prepare/SKILL.md`: after the `featureCloses` bullet, a new bullet for `featureSection`: "{{#slot "feature.paragraphs"}}Add no paragraph.{{/slot}}", placed so that the paragraphs come after the template's last paragraph and before the drafted issues. Name: `feature.paragraphs`, in the dotted `<area>.<what>` form. The slot applies to `kind: 'feature'` only.
- `core/README.md`: a row in the table of slots (`prepare`).
- `docs/overlay/skills.md`: a row in the slots table: "The paragraphs your project adds to the description of the feature's pull request, and where each one comes from." Default: "None."
- `docs/overlay/pipeline.md`, line 273: one more sentence, next to `feature.closes`.
- `.factory/slots/feature.paragraphs.md` (this repo): list each `not-run` demo with its reason. The text names the source: the highest `verify-<n>` directory of each ticket under `docs/features/<feature>/.pipeline/<ticket>/`, its `handoff.json`, `results` with `state: 'not-run'`. A feature with none leaves the paragraph out. Output format: `**Demos not run:**` then one bullet per demo: the ticket, the command, the reason.
  - Risk: the ticket records are on `bernard/records` (ADR-0063) and `.pipeline/` is git-excluded, so the `ready-for-review` segment's `prepare` session may not see them. Resolution in the implementation: the first thing `implement` checks is whether the feature's working copy holds the tickets' `.pipeline/` folders at that step, since `prepare` already reads the `optimise` and `digest` handoffs "in the directory next to" its own. If it does not, the slot text reads them through the records port's checkout (`git show origin/bernard/records:<path>`). That file stays at the repo level either way.
- `demo/app/.factory/slots/feature.paragraphs.md`: fills it for the app: a **Migrations** paragraph that lists the files of `db/migrations/` that the tickets add, or leaves it out. Rendered into the app's `prepare` skill by `bernard sync --cwd demo/app`.
- `fixtures/`: `pnpm sync:all` regenerates the rendered `prepare` skill of each fixture and the repo's own `.claude/`.

### The demo, `CONTRIBUTING.md`, docs

- `CONTRIBUTING.md`, a new subsection under _Checks_ or _Tests_: the rule on demo scripts (criterion 6). "A demo script fails by itself when its claim is false, and has no test of its own. A demo that needs Docker, Coder, a token or Chromium declares it in `needs` of the `write` handoff, and is `not-run`, with the reason, where one is missing."
- `demo/README.md`: _What it shows_ gets two entries.
  - The `docs-demo` graph: `pnpm demo:docs-demo` draws it with `bernard pipeline --cwd .`, and prints the two lanes. It runs the test of `verify` on fakes (the same one as `pnpm test:int`).
  - The `feature.paragraphs` slot: `demo/scripts/docs-demo.sh` runs `bernard sync --cwd demo/app` into a temp copy and greps the rendered `prepare` skill for the app's paragraph, failing when it is absent. The demo script has no test of its own: it fails when its claim is false, as the new rule says.
- `package.json`: `demo:docs-demo`.
- `docs/overlay/pipeline.md`, `docs/recipes/graphs.md`: a short recipe section on the `docs-demo` shape (a parallel step of a script and a read-only skill whose failure goes to one writer), as the recipe holds the other graph patterns.
- A new ADR through the `adr` skill, for the slot (`feature.paragraphs`) and the graph's rules: it extends ADR-0066's use and ADR-0052's `result.json`, but reverses no accepted one. The IDR is updated through the `idr` skill if `docs/idr/` holds a subject on ticket graphs.
- The glossary (`docs/glossary/`) holds the terms _Lane_, _Parallel step_, _Command step_ already. Nothing new, except an entry for the graph if `work-units.md` lists the graphs the factory declares.

### The test of `verify`

`packages/cli/test/verify-script.int.test.ts` (an integration test: it spawns the script). Fakes: a temp directory with a `.factory/slots/checks.command.md` of two or three commands, a fake `pnpm` on `PATH` that records its arguments and exits with the code a file says, demo commands that are shell scripts of the temp directory, a `write-1/handoff.json`, and a `BERNARD_REQUEST`. It covers:

- **a red check** (criterion 3): the check fails, the demos still run, the exit is `1`, and `result.json` has the check `failed` and every demo's result.
- **a failing demo followed by a passing one** (criterion 3): the second runs and is `passed`, the exit is `1`, and the checks' results are there too.
- **a `not-run` demo** (criterion 4): `needs: ['docker']` with `docker` absent from `PATH` (the fake `PATH` holds no `docker`): its state is `not-run` with the reason, its command is never executed (a marker file stays absent), the exit is `0`, the handoff names it.
- **a typo in `needs`** never reaches the script: the `write` handoff schema refuses it. Covered by a test of the schema if the handoffs of `.factory/pipelines.ts` have one, otherwise by `pnpm check:sync`'s load.

The test's title style follows `CONTRIBUTING.md`: behaviours in the glossary's words.

## Decisions I took

| Question | Decision | Why |
| --- | --- | --- |
| Slot name | `feature.paragraphs` | `<area>.<what>`, next to `feature.closes`. |
| Language of `verify` | Extensionless Node ES module | JSON in and out, and no dependency; bash would need `jq`. |
| How `verify` finds the checks | Backticked `pnpm …` spans of the slot, without `<` | The ticket says it runs the commands of that slot, and the slot is prose. |
| Where the test lives | `packages/cli/test/` as an integration test | Vitest only runs `packages/`, and the test spawns the script. |
| `proofread` with minor findings | Passes | A nit must not send the ticket back to `write`. |
| Scope of `write` | The ticket's list, plus `CLAUDE.md` | The rule says "the root Markdown files". |
| Name of the checks' failure class | `verify-red` | Not routed apart: the `failureClasses` of `review` are not used. |
| Where `not-run` is listed | `feature.paragraphs`, from the latest `verify` handoff of each ticket | The ticket asks for it. |

## Acceptance criteria

| # | Criterion | How it is checked |
| --- | --- | --- |
| 1 | The config loads, and `bernard pipeline` draws two lanes | `pnpm check:sync` loads `.factory/pipelines.ts` (load checks: scopes, `script` executable, handoffs used). `pnpm demo:docs-demo` runs `bernard pipeline --cwd .` and greps the drawing for `verify` and `proofread` in one `review` state. |
| 2 | The `description`s route docs and demo tickets to `docs-demo`, and the rest to `ticket` | A review of the two texts, and `pnpm demo:docs-demo` prints the `graphs` list the `tickets` request carries. No model call. |
| 3 | `verify` fails on a red check or a failing demo, and still reports the rest | Cases 1 and 2 of `verify-script.int.test.ts`. |
| 4 | `verify` passes with a `not-run` demo, and the feature's pull request names it | Case 3 of the same test, for the pass. The pull request: `feature.paragraphs` in this repo and the demo app's render checked by `pnpm demo:docs-demo`. |
| 5 | When both lanes fail, `write` receives both failures | `packages/orchestrator/test/parallel.test.ts` already covers it. No new test. |
| 6 | `CONTRIBUTING.md` states the rule on demo scripts | The new subsection, read by the `proofread` lane of this ticket's own review and by `check:docs`' guide checks. |

Also run: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm check:consumers`, `pnpm check:sync` (after `pnpm sync:all`), `pnpm check:docs` (after `pnpm docs:pipeline` if it asks), and `pnpm test:int packages/cli/test/verify-script.int.test.ts`.

## Tickets, as I see the split

1. The `feature.paragraphs` slot in the core, its docs, this repo's and the demo app's fill-in, `pnpm sync:all`.
2. The `verify` script and its test.
3. The `write` and `proofread` skills, the handoffs, the graph, the scopes, the descriptions.
4. `CONTRIBUTING.md`, `demo/README.md`, the demo script, the ADR and the recipe.

Tickets 2 and 3 are code (`ticket` graph, since `.factory/pipelines.ts` is not in the `docs-demo` scope), and 4 is the first one the new graph would take.

## Out of scope

Shipping the graph in the core, and giving workspaces what the replay needs (Coder, a token).
