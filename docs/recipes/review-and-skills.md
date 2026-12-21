# Review and skills

Change what the reviewers check, and what a core skill does.

**I want to…**

- [add a check to the review](#add-a-check-to-the-review), such as a linter
- [run a slow suite once per feature](#run-a-slow-suite-once-per-feature), instead of in every step
- [give a reviewer my own criteria](#give-a-reviewer-your-own-criteria)
- [replace a core skill](#replace-a-core-skill), when no slot covers the change

Each recipe ends with `bernard sync`, and a commit of `.factory/` with the generated files.

## Add a check to the review

Say your project runs `knip` to catch dead code.

1. Add it to the command the steps run, in `.factory/slots/checks.command.md`:

   ```md
   `pnpm check`, which runs the linter, the type-checker, `knip` and the unit tests.
   ```

   `implement` and `apply-review` run it before they finish, `validate` reports it red, and `code-review` stops on red before it pays three reviewers.

2. Tell the reviewers what it guarantees, in a row of `.factory/slots/review.detectors.md`:

   ```md
   | Family | Detector | Guarantee |
   |---|---|---|
   | An export, a type or a file that nothing consumes | `knip` | hard |
   ```

   A `hard` family is left to the tool. A partial guarantee says where it stops, such as `only for the cases the tests exercise` or `baseline: the files listed in knip.json`.

## Run a slow suite once per feature

Every step that runs the checks runs the whole of `checks.command`, and each ticket's steps run it again. A suite that takes minutes, such as integration tests, belongs in one command step of the downstream ([ADR-0052](../adr/0052-what-a-command-step-is.md)):

- no session and no token;
- once, on the feature's branch, with every ticket landed.

This repository does it for `pnpm test:int`.

1. Take the suite out of `.factory/slots/checks.command.md`, and say there that a step of the pipeline runs it, so that no skill does:

   ```md
   `pnpm check`: the linter, the type-checker and the unit tests.

   Never run the whole of `pnpm test:int`: the pipeline's `int-tests` step runs it, once per feature. Run an integration test by its file, and only one you wrote or changed.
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

3. Run it between `sync` and `ready-for-review`, in the pipeline's `downstream`, and send its red to the core's `ci-fix` skill, which reads `failedChecks`:

   ```ts
   downstream: {
     start: 'sync',
     steps: {
       sync: { segment: 'sync', exits: { synced: 'int-tests' } },
       'int-tests': { script: 'int-tests.sh', onPass: 'ready-for-review', onFail: { 'ci-red': 'ci-fix' }, timeout: '30m' },
       'ci-fix': { onPass: 'int-tests' },
       'ready-for-review': { segment: 'ready-for-review', exits: { ready: 'DONE' } },
     },
   },
   ```

The fast checks stay in `checks.command`: the steps that write code need them to know they are done, and a step that only reads pays one command for them.

## Give a reviewer your own criteria

1. Copy the default criteria from the core agent, such as the list in [core/agents/review-security-bugs.md](../../core/agents/review-security-bugs.md) between `{{#slot "review.security-bugs.criteria"}}` and `{{/slot}}`, into `.factory/slots/review.security-bugs.criteria.md`.
2. Edit it: add your rules, drop the ones that do not apply.

The slot replaces the whole list, all three of its subsections: _Security_, _Bugs_ and _Performance_.

## Replace a core skill

When no slot covers the change, replace the whole skill. Say your team writes its commits its own way, and `prepare` must follow:

1. Copy `core/skills/prepare/` to `.factory/skills/prepare/`, and edit it. Keep its `name` and `disable-model-invocation: true`.
2. Declare it in `.factory/factory.config.ts`:

   ```ts
   overrides: [
     { kind: 'skill', name: 'prepare', reason: "Commits follow the team's own convention." },
   ],
   ```

From now on, `bernard sync` warns when the core changes `prepare`: compare your version with the new one. An agent or a fragment is overridden the same way, with `kind: 'agent'` or `kind: 'fragment'`.
