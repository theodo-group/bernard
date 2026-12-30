# Test your setup with a dry run

The core's `dry-run` pipeline runs a single command, a timer by default, where a feature's sessions would run. It uses your runner, your records and your telemetry, and delivers nothing: no ticket, no pull request.

```sh
bernard run --pipeline dry-run
```

**Check it worked:** `bernard status` shows the feature `dry-run-<date>`, on the UTC date, done after a minute.

Both of its inputs are optional:

| Input | Default | How to set it |
|---|---|---|
| The feature's name | `dry-run-<date>`, then `-2`, `-3`… | `bernard run my-check --pipeline dry-run` |
| The seconds the timer lasts | `60` | `DRY_RUN_SECONDS=300 bernard run --pipeline dry-run`, with `--forward DRY_RUN_SECONDS` on Coder |

Before the run, `bernard run` checks the credential of your sessions, as for any pipeline.

> [!WARNING]
> Do not give it a tracker key: the run would move that issue to done, as any feature that ends.

## Launch a series

To see how your machine or your Coder takes several runs at once:

```sh
for i in {1..8}; do DRY_RUN_SECONDS=300 bernard run --pipeline dry-run --yes --forward DRY_RUN_SECONDS & done; wait
```

- Each launch takes a name of its own, even when they start at once.
- `bernard status` or `bernard view` shows them side by side.
- Each run holds one workspace, its feature's: a dry run has no ticket.

## Check more than the runner

Set your own command in `.factory/factory.config.ts`, such as a script that checks the accesses your steps need:

```ts
dryRun: { command: './scripts/check-access.sh' },
```

- It runs from the root of the feature's working copy, and replaces the timer. To keep a delay, write `./scripts/check-access.sh && sleep 60`.
- Its output is the step's log, in the viewer and in `bernard attach`.
- Exit `0` ends the feature. Any other failure stalls it at once, with no second try: `bernard resume <feature> --retry` runs the command again.
- It has an hour, then it counts as a crash.

On Coder, the workspace reads the config and the script from the base branch: merge them first.
