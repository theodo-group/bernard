# Getting started

Six steps take your project from the factory's package to a green `bernard sync`, and leave it with a `.factory/` folder and the native files of your harness.

![What bernard sync reads and writes: the core and your overlay in, the declared skills, the harness settings and the lock file out, and sync --check in CI.](assets/sync-light.svg#gh-light-mode-only)
![What bernard sync reads and writes: the core and your overlay in, the declared skills, the harness settings and the lock file out, and sync --check in CI.](assets/sync-dark.svg#gh-dark-mode-only)

At the end, your project has:

- a `.factory/` folder: the factory's package, pinned, and your overlay, your project's settings and content, which you own;
- the native files of your harness (`.claude/`, `.pi/` or `.github/`), the skills your config declares and the harness's settings, rendered by `bernard sync` and committed.

To run a feature through the pipeline with `bernard run`, you need a runner:

- Start with the local one, which runs the feature and each ticket in a git worktree on your machine: `adapters: { runner: { type: 'local' } }` ([Runner](overlay/runner.md)).
- The [demo](../demo/README.md) shows a feature end to end, on it or on Coder.

The words this guide uses (core, overlay, prompt, slot, skill, step…) are defined in [CONTEXT.md](../CONTEXT.md).

## Prerequisites

- Node 24 and pnpm.
- Your project in a git repository.
- [`tmux`](https://github.com/tmux/tmux) in the workspace image on Coder, where `bernard run` and `bernard resume` start the run in a `tmux` session and return. The local runner needs it only with `supervisor: 'tmux'`: by default, it starts the run in a process of its own, on any OS ([Where a run goes on](overlay/runner.md#where-a-run-goes-on)).
- With `supervisor: 'tmux'` on the runner, steps outlive a stopped run too: a resumed run picks up the step a stopped run left ([Runner](overlay/runner.md)). Without it, each step runs attached to the run, and a stopped run runs it again.
- A `timeout` that takes `-s` and `-k`, which command steps run under: GNU coreutils' or macOS's own from macOS 26; on an older macOS, `brew install coreutils`.
- The harness your project runs: [Claude Code](https://docs.claude.com/en/docs/claude-code), [Pi](https://github.com/badlogic/pi-mono) or [GitHub Copilot CLI](https://docs.github.com/copilot/how-tos/copilot-cli).
- The command-line tool of the forge your pull requests open on, signed in: [`gh`](https://cli.github.com/) for GitHub, or [`az`](https://learn.microsoft.com/cli/azure/) with the `azure-devops` extension for Azure DevOps.

## 1. Install the factory

From your project's root:

```sh
mkdir .factory
pnpm --dir .factory --ignore-workspace add -E @theodo/bernard@latest
alias bernard=.factory/node_modules/.bin/bernard
```

- It installs the factory's package, [`@theodo/bernard`](https://www.npmjs.com/package/@theodo/bernard), from npm in `.factory/`.
- `@latest` installs the latest version, `@0.1.0` a given one.
- A version with a suffix, such as `-beta.0`, is a pre-release: `@latest` never installs it, `@next` installs the last one published.
- `-E` pins the exact version, which a minor of a 0.x version may break.
- `.factory/package.json` now pins the factory. Commit it, with `.factory/pnpm-lock.yaml`: your team and your CI install the factory with `pnpm --dir .factory --ignore-workspace install`.
- `--ignore-workspace` keeps the factory out of your own pnpm workspace, if your project has one.
- Put the alias in your shell profile: it runs the factory each project pins, from that project's root.
- Every command below runs from your project's root; `--cwd <project>` runs it from elsewhere.

## 2. Create the overlay

```sh
bernard init --harness claude-code --forge github --name "My project"
```

- `--harness` is `claude-code`, `pi` or `copilot`.
- `--forge` is `github`, `gitlab` or `azure-devops`: the forge where your pull requests open and your CI runs, whatever your tracker is. Jira with Azure DevOps is `--forge azure-devops`.
- The starter sets the forge as `adapters.forge` in the config; on a self-managed GitLab, add its `host` ([the overlay](overlay/forge.md)).
- It writes the forge's [starter overlay](../fixtures/starters/), which CI keeps valid against the current core, next to the factory's package (ADR-0027), and makes `.factory/package.json` an ES module, as the config is written.
- On GitHub, with Claude Code or GitHub Copilot, it writes `.github/workflows/maintenance.yml`, which [cleans up the project every day](recipes/maintenance.md) once you add its secrets. Delete it if you do not want it.
- It adds to your `.gitignore` the scratch folder, where the steps put their working files, and `.factory/node_modules/`.

```
.factory/
├── package.json                # the factory's pinned version
├── pnpm-lock.yaml
├── factory.config.ts           # harness, project, paths, forge
├── slots.ts                    # your text in the core's prompts
├── skills.ts                   # the skills your developers call
├── pipelines.ts                # the pipeline, its steps, gates and routes
└── prompts/plan.ts             # the prompt of the plan step, yours to change
```

In `factory.config.ts`:

- `adapters.forge` is your forge.
- `project.language` is the language of the feature's documents, the review findings and the PR text: English until you change it.
- `slots`, from `slots.ts`, fills the text the core's prompts share: the next section.
- `skills`, from `skills.ts`, declares the skills your developers call: `code-review` reviews a change on demand with the core's three reviewers.
- Every other field but the harness and the project's name is optional and described in [overlay.md](overlay.md).
- The config imports `defineConfig` from `@theodo/bernard/config`, which your editor types from the installed package.
- It imports `slots.ts` as `./slots.js`: TypeScript finds the `.ts` file, with no option to set in your `tsconfig.json`.

In `pipelines.ts`:

- `definePipelines` declares the pipelines a feature goes through, and the segments and handoffs their steps share.
- The starter's `upstream` is an interactive `plan` step, whose prompt `bernard sync` renders as the `/plan` skill: with it, you write the feature's `plan.md` in your own harness. Then comes `tickets`, an agent step on the core's `tickets` prompt: `agent(tickets(), { onPass: 'DELIVER' })`. The core's graph delivers the tickets.
- The runner works in a worktree or a workspace cut from the base branch: commit `plan.md` there, and push it for Coder, then `bernard run <feature> --upstream-done` ends the `plan` step and goes on.
- Delete the file and the core's pipeline applies: its upstream runs `tickets` alone, from the documents in the feature's folder, committed on the base branch, or from its tracker issue. [Pipeline](overlay/pipeline.md) says how to shape your own.

## 3. Fill the slots

A slot is a text the core's prompts share, where your project's content goes. `slots.ts` replaces the default of each slot it names. Rewrite the starter's two for your project:

| Slot | Write | Example |
|---|---|---|
| `checks.command` | The command that runs your checks, and what it covers. | `` `pnpm check`: lint, type-check, unit tests. `` |
| `context.sources` | The documents that hold your standards, ADRs and glossary. | `` - `docs/adr/`: the decisions. `` |

- A slot is text, or a function of the prompt's context: ``({ harness }) => `${harness.contextFile}` `` names `CLAUDE.md` or `AGENTS.md`.
- Leave a slot out and the core's default applies. A key no slot has fails the load of the config.
- `bernard slots` lists every slot, what to put there, and the steps that read it. `bernard slots checks.command` shows one whole, with its default.
- The other slots, such as `ticket.format` or the reviewers' criteria, are listed in [Prompts, slots and skills](overlay/prompts.md#slots).

## 4. Sign in to your forge

A feature ends on `ready-for-review` by default, in its downstream, and its tickets on `merge`, which lands each one on the feature's branch: the core's `ready-for-review` segment runs `bernard ready-for-review`:

- Its `describe` step runs the core's `prepare` prompt, which commits the change and writes the description of the pull request. The command syncs the branch with its base, opens the pull request on your forge and waits for its checks, and the `ci-fix` step fixes them when they are red.
- Its commit conventions are Conventional Commits, and it starts the title with the ticket's key in your tracker, such as `feat(SHOP-142): …`, so that Jira links the pull request.
- It goes through your forge's tool, signed in where the steps run ([the overlay](overlay/forge.md)):

| Forge | Sign in |
|---|---|
| GitHub | `gh auth login` |
| GitLab | `glab auth login` |
| Azure DevOps | `az login`, with the `azure-devops` extension |

## 5. Sync

```sh
bernard sync
```

```
✓ 7 file(s) in sync
```

- `bernard sync` rendered the skills of your config and of its interactive steps, with the subagents they list, into `.claude/` (`.pi/` on Pi, `.github/skills/` and `.github/agents/` on GitHub Copilot).
- It wrote `.factory/README.md`, the links to these guides at your version, and `.factory/factory.lock.json`, the list of what it generated.
- Open `.claude/skills/code-review/SKILL.md`: your checks command is in it, and its three reviewers are in `.claude/agents/`.
- The steps' prompts are not rendered: a session gets its own when it starts.
- Commit `.factory/` and the generated files together.
- Never edit a generated file: change the overlay and sync again.
- `bernard sync` only touches the files its lock lists, so your own skills in `.claude/` stay.

On Claude Code, the sync also writes `.claude/hooks/sync-factory.sh` and adds a `PostToolUse` hook to `.claude/settings.json`, keeping your own settings and hooks ([IDR](idr/overlay-and-harness-rendering.md#the-sync-hook)):

- Each time a session edits a file of `.factory/`, the generated files are synced again.
- The hook does nothing until the factory is installed in `.factory/`, and never stands in a session's way: an edit outside `.factory/` starts no sync, and a sync that fails hands its reason to the session, which fixes the overlay.
- An edit made through a shell command, such as `sed -i`, starts no hook: run `bernard sync` after it.

The lock records that settings file whole, `.pi/settings.json` on Pi: after you edit it, run `bernard sync`, or `sync --check` fails.

When it fails, it says why, and writes nothing:

- an invalid config field, a slot neither the core nor `ownSlots` declares, or a prompt's params that its schema refuses;
- a file of yours where it would write one, such as your own `.claude/skills/plan/`.

## 6. Check it in CI

Add a CI job, in GitHub Actions or Azure Pipelines, that installs the factory and fails when the generated files no longer match the overlay:

```sh
pnpm --dir .factory --ignore-workspace install --frozen-lockfile
.factory/node_modules/.bin/bernard sync --check
```

Keep the tickets' records out of your linters and formatters: the orchestrator writes them, and no step may touch them.

- `bernard run` stores them in `.pipeline/` of each feature's folder, on the `bernard/records` branch by default ([Records](overlay/records.md)).
- The factory git-excludes `.pipeline/` in every working copy, so no code branch and no pull request's diff shows them.

If a tool still reaches them, in a checkout of the records branch or in a working copy:

- A formatter that checks them, such as Biome or Prettier on JSON, fails a step's checks on a file the step cannot fix.
- With Biome, add `"!**/.pipeline"` to `files.includes`; with Prettier, `**/.pipeline/` to `.prettierignore`.

To see the pipeline your config draws, as Mermaid diagrams:

```sh
bernard pipeline --out docs/pipeline.md
```

## Update the factory

Install the latest version, or put the one you want in place of `latest`, then sync:

```sh
pnpm --dir .factory --ignore-workspace add -E @theodo/bernard@latest
bernard sync
```

- Review the diff of the generated files like any other change, then commit it with `.factory/package.json` and `.factory/pnpm-lock.yaml`. The core's prompts change without a diff in your repo.
- Read the [changelog](../CHANGELOG.md) from the version you left, and follow its upgrade steps. `bernard sync` names both versions and the file's path, `.factory/node_modules/@theodo/bernard/CHANGELOG.md`, even when it refuses the old config. On Claude Code, the sync hook tells the session.
- Renovate and Dependabot follow the pin like any npm dependency, in `.factory/`.
- `bernard sync` warns when the core changed the default delivery graph you reshaped: review your version against it. A prompt you wrote in place of a core one gets no warning.
- A teammate who pulls the upgrade reinstalls the factory with `pnpm --dir .factory --ignore-workspace install`.
- Until then, `bernard sync` refuses to run: the bernard they have installed is older than the one that last synced the project, and would take the generated files back to its own core.

## Next

- [overlay.md](overlay.md): every config field, every slot, and how to write a prompt or add a skill.
- [recipes.md](recipes.md): common changes, such as adding a check to the review or removing a gate.
- [pipeline.md](pipeline.md): the default pipeline, drawn from the orchestrator.
- [observability.md](observability.md): following a run's spans in Jaeger, Grafana Tempo, Honeycomb or Datadog.
- [demo/README.md](../demo/README.md): a feature delivered end to end by `bernard run`.
- [fixtures/](../fixtures/): a reference overlay per harness, and this repo's own [`.factory/`](../.factory/).
