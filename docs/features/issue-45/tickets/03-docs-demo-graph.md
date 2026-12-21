# The `docs-demo` graph, the `write` and `proofread` skills

Graph: `ticket`, since `.factory/pipelines.ts` is outside the scope of any other graph.
Depends on: 02-verify-script.

## Goal

Declare the `docs-demo` graph in the `feature` pipeline, with its two lanes, its skills, its handoffs and its scopes, and route docs and demo tickets to it.

## Scope

- `.factory/pipelines.ts`:
  - `delivery.graphs['docs-demo']`: `start: 'write'`, `write: { onPass: 'review', model: 'deep' }`, `review: { parallel: ['verify', 'proofread'], onPass: 'merge', onFail: 'write' }` (no `onExhausted`: the ticket blocks), `verify: { script: 'verify', timeout: '30m' }`, `proofread: { model: 'deep' }`, `merge: { segment: 'merge', exits: { merged: 'DONE' } }`.
  - `description` of `docs-demo`: a change only to documentation or the demo, the files its `write` step may write, with no other source and no test. `description` of `ticket` narrowed to "A change to source or tests, with the docs and demo that go with it."
  - `scopes`: `write` (`docs/**`, `demo/**`, `README.md`, `CONTEXT.md`, `CONTRIBUTING.md`, `CLAUDE.md`, `packages/*/README.md`, `packages/docs/**`, `package.json`), `verify` (`tmp/**`, `packages/docs/.vitepress/.temp/**`), none for `proofread`.
  - `handoffs`: `write` with `demos: [{ command, proves, needs }]` where `needs` is a list of `z.enum(['docker', 'coder', 'claude-token', 'copilot-token', 'chromium'])`, and `answers: [{ from, finding, verdict: 'fixed' | 'contested' (+ proof) }]`; `proofread` with `findings: [{ file, line?, severity: 'blocking' | 'major' | 'minor', summary, evidence }]`. No entry for `verify`. The `proofread` result fails the lane on a blocking or major finding only.
- `.factory/skills/write/SKILL.md` (`disable-model-invocation: true`, in the style of `.factory/skills/config`): starts from the feature's diff, finds every mention of what changed and updates the docs, ADRs (a reversal is a new ADR, an accepted one is never edited), glossary and demo; on a retry reads `handoff.json` of each `failures` entry's `handoffDir` and answers each finding; lists `demos`; demo scripts fail by themselves and have no test; stays in the `writeScope`, else an open question; does not commit.
- `.factory/skills/proofread/SKILL.md`: read-only; reads the diff and the latest `write` handoff; runs no check and no demo; judges truth to the code, stale or missing mentions, and demos that could pass while their claim is false; hands off `findings`.
- Rendered output and generated files: `pnpm sync:all`, `pnpm docs:pipeline` if `check:docs` asks, the `.factory/factory.lock.json` if it changes.
- Every file `git grep` finds naming the `ticket` graph description or the list of graphs the factory declares.

## Acceptance criteria

1. `pnpm check:sync` loads the config: scopes do not overlap between lanes, the `verify` script is executable, every handoff is used by a step.
2. `bernard pipeline --cwd .` draws `verify` and `proofread` as the two lanes of one `review` step.
3. A `write` handoff with `needs: ['dockr']` is refused by the schema; one with `needs: ['docker']` and `demos: []` for a docs-only ticket is accepted (a test of the schema, or of the loaded config).
4. `review` has no `onExhausted`: the loaded config resolves it to `BLOCK`.
5. The two descriptions send docs and demo tickets to `docs-demo` and a ticket that changes other source to `ticket`.
6. The `ticket` and `config-evolution` graphs are otherwise unchanged, and `packages/orchestrator/test/parallel.test.ts` still passes (both failed lanes reach `write`).
7. `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm check:consumers`, `pnpm check:sync` and `pnpm check:docs` pass.

## Out of scope

The `verify` script (ticket 02), the `feature.paragraphs` slot (ticket 01), `CONTRIBUTING.md`, the demo, the ADR and the recipe (ticket 04), shipping the graph in the core.
