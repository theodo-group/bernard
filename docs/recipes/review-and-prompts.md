# Review and prompts

Change what the reviewers check, and what a core prompt says.

**I want to…**

- [add a check to the review](#add-a-check-to-the-review), such as a linter
- [run a slow suite once per feature](#run-a-slow-suite-once-per-feature), instead of in every step
- [give a reviewer my own criteria](#give-a-reviewer-your-own-criteria)
- [replace a core prompt](#replace-a-core-prompt), when no slot covers the change
- review some tickets apart, in their own graph: [docs and demo tickets](#review-docs-and-demo-tickets-apart), [the pages a viewer ticket changes](#review-the-pages-a-viewer-ticket-changes)

Each recipe changes `.factory/`, which you commit. A change to a slot or a step's prompt needs no `bernard sync`.

## Add a check to the review

Say your project runs `knip` to catch dead code.

1. Add it to the command the steps run, in `slots` of `.factory/factory.config.ts`:

   ```ts
   checks: { command: '`pnpm check`, which runs the linter, the type-checker, `knip` and the unit tests.' },
   ```

   `implement` and `apply-review` run it before they finish, `validate` reports it red, and `code-review` stops on red before it pays three reviewers.

2. Tell the reviewers what it guarantees, in a row of the `review.detectors` slot:

   ```ts
   review: {
     detectors: `| Family | Detector | Guarantee |
   |---|---|---|
   | An export, a type or a file that nothing consumes | \`knip\` | hard |`,
   },
   ```

   A `hard` family is left to the tool. A partial guarantee says where it stops, such as `only for the cases the tests exercise` or `baseline: the files listed in knip.json`.

## Run a slow suite once per feature

Every step that runs the checks runs the whole of `checks.command`, and each ticket's steps run it again. A suite that takes minutes, such as integration tests, belongs in one command step of the downstream ([ADR-0052](../adr/0052-what-a-command-step-is.md)):

- no session and no token;
- once, on the feature's branch, with every ticket landed.

This repository does it for `pnpm test:int`.

1. Take the suite out of the `checks.command` slot, and say there that a step of the pipeline runs it, so that no session does:

   ```ts
   checks: {
     command: `\`pnpm check\`: the linter, the type-checker and the unit tests.

   Never run the whole of \`pnpm test:int\`: the pipeline's \`int-tests\` step runs it, once per feature. Run an integration test by its file, and only one you wrote or changed.`,
   },
   ```

2. Write `.factory/scripts/int-tests.sh`, executable, which answers a red suite as a red CI:

   ```bash
   #!/usr/bin/env bash
   set -euo pipefail

   if pnpm test:int 2>&1 | tee tmp/int-tests.log; then
     exit 0
   fi
   echo '{"failureClass":"ci-red","error":"pnpm test:int is red: its output is in tmp/int-tests.log","handoff":{"failedChecks":[{"name":"pnpm test:int","state":"FAILURE","link":""}]}}' >"$BERNARD_HANDOFF_DIR/result.json"
   exit 1
   ```

3. Run it between `sync` and `ready-for-review`, in the pipeline's `downstream`, and send its red to a step on the core's `ciFix` prompt, which reads `failedChecks`:

   ```ts
   downstream: {
     start: 'sync',
     steps: {
       sync: { segment: 'sync', exits: { synced: 'int-tests' } },
       'int-tests': { script: 'int-tests.sh', onPass: 'ready-for-review', onFail: { 'ci-red': 'ci-fix' }, timeout: '30m' },
       'ci-fix': agent(ciFix(), { onPass: 'int-tests' }),
       'ready-for-review': { segment: 'ready-for-review', exits: { ready: 'DONE' } },
     },
   },
   ```

The fast checks stay in `checks.command`: the steps that write code need them to know they are done, and a step that only reads pays one command for them.

## Give a reviewer your own criteria

1. Copy the default criteria of a reviewer, such as `coreSlots.review['security-bugs'].criteria` of `@theodo/bernard/prompts`, defined in [packages/contracts/src/core/slots/review.ts](../../packages/contracts/src/core/slots/review.ts), into `slots.review['security-bugs'].criteria` of `.factory/factory.config.ts`.
2. Edit it: add your rules, drop the ones that do not apply.

The slot replaces the whole list, all three of its subsections: _Security_, _Bugs_ and _Performance_.

## Replace a core prompt

When no slot covers the change, give the step your own prompt. Say your team writes its commits its own way, and the `prepare` step of `merge` must follow:

1. Write the prompt in `.factory/prompts/prepare.ts`, from the core's [prepare.ts](../../packages/contracts/src/core/prompts/prepare.ts), and keep the slots it reads:

   ```ts
   import { definePrompt, z } from '@theodo/bernard/config'
   import type { CoreContext } from '@theodo/bernard/prompts'

   export const prepare = definePrompt(z.strictObject({}), (_params, { slots }: CoreContext) => `…`)
   ```

2. Declare a segment named `merge` in `.factory/pipelines.ts`, which spreads the core's and swaps the step's prompt:

   ```ts
   import { MERGE_SEGMENT, definePipelines } from '@theodo/bernard/config'
   import { prepare } from './prompts/prepare.ts'

   export default definePipelines({
     pipelines: { default: {} },
     segments: {
       merge: { ...MERGE_SEGMENT, steps: { ...MERGE_SEGMENT.steps, prepare: { ...MERGE_SEGMENT.steps.prepare, prompt: prepare() } } },
     },
   })
   ```

The `ready-for-review` segment's `describe` step runs `prepare` too: spread `READY_FOR_REVIEW_SEGMENT` the same way. Your prompt no longer follows the core's: read the changelog of each upgrade.

## Review docs and demo tickets apart

This repo's `docs-demo` graph reviews a ticket that changes only docs and the demo with a script and a read-only agent step at once, both answered by one writer:

```ts
review: { parallel: ['verify', 'proofread'], onPass: 'merge', onFail: 'write' },
verify: { script: 'verify' },
proofread: agent(proofread(), { model: 'deep' }),
```

- `write` gets the failure of each failed lane, and with no `onExhausted` a ticket blocks once `review` spent its failures. `proofread` has no write scope, so it is read-only.
- **Why not the `ticket` graph**: across 27 docs and demo tickets, `code-review` took 61% of the cost for one major or blocking finding in Markdown, and some demos passed without being run. `verify` runs each declared demo, or says why it did not. The price: 18 of the 28 major or blocking findings were in the demo, and no code reviewer reads the demo scripts anymore. `proofread` only looks for a demo that could pass while its claim is false.

## Review the pages a viewer ticket changes

This repo's `viewer` graph gives a ticket that changes what the viewer shows a second review lane, which looks at the pages, then pushes their screenshots for the feature's pull request:

```ts
validate: agent(validate(), { onPass: 'review', onFail: 'implement' }),
review: { parallel: ['code-review', 'ui-review'], onPass: 'screenshots', onFail: 'apply-review' },
'code-review': agent(codeReview(), { model: 'deep', subagents: coreReviewers }),
'ui-review': agent(uiReview(), { model: 'deep' }),
'apply-review': agent(applyReview(), { onPass: 'review' }),
screenshots: { script: 'screenshots', onPass: 'merge', timeout: '10m' },
```

- **The lanes**: `code-review` reads the diff, as in the `ticket` graph, and writes only in `tmp/factory/`. `ui-review` builds the viewer, shoots the ticket's shots on `fixtures/viewer-run/` and judges each PNG against the rules of [the viewer](../../packages/viewer/README.md), writing only in `tmp/ui-review/`. `apply-review` answers both, the `ui-review` findings in its `uiFindingsFrom` and `uiVerdicts`.
- **Why a UI review**: a code reviewer reads classes and CSS, not the page. A state told by a color alone, a cut-off label or an animation of a property other than `transform` and `opacity` shows on the screenshot.
- **The price**: with no `onExhausted`, a ticket blocks once `review` spent its failures. `code-review` no longer lets a ticket merge with its findings left, as in the `ticket` graph: `screenshots` would have no approved page to push.
- **The screenshots**: the `screenshots` script (`.factory/scripts/screenshots`) pushes the PNGs of the latest `ui-review` to the `assets/<feature>` branch, `<ticket>/<shot>.png` ([GitHub](../github.md#branches)). Its handoff names the branch and the files, from which `prepare` fills the screenshots paragraph of the feature's pull request description.
- **The shots**: `implement` hands off `shots`, a field this repo adds to its [handoff](../overlay/steps.md#handoffs), and `apply-review` new ones when its fixes change them. `[]` when the ticket changes no page. Each shot is a page, in the shape `--shots` of `packages/viewer/screenshots/shoot.ts` reads:

```json
{
  "name": "handoff",
  "route": "/features/{feature}?attempt={run}/ticket-02/implement-1",
  "ready": ["Reprises", "ticket-02: human-review"],
  "before": [
    { "click": { "role": "tab", "name": "Handoff" } },
    { "waitFor": { "role": "table", "name": "criteria" } }
  ]
}
```

- `name`: the PNG's file name, in `[a-z0-9-]+`.
- `route`: the page's path, where `{run}` and `{feature}` stand for the ids of the fixture's run.
- `ready`: the texts the loaded page shows.
- `before`: the clicks and waits, by ARIA role and accessible name, that bring the page to the state the ticket changed.
