# The overlay

The overlay is everything your project adds to or changes in the core. It lives in `.factory/`, in your repo: a step's session gets its prompt when it starts, and `bernard sync` renders the skills your config declares into your harness's files ([IDR](idr/overlay-and-harness-rendering.md#where-a-prompt-goes)).

![How the core and the overlay reach the harness: the prompts and slots go to each step's session at launch, and bernard sync writes the declared skills and the lock file.](assets/factory-structure-light.svg#gh-light-mode-only)
![How the core and the overlay reach the harness: the prompts and slots go to each step's session at launch, and bernard sync writes the declared skills and the lock file.](assets/factory-structure-dark.svg#gh-dark-mode-only)

**I want to…**

- set up: [write the config](#config), [switch harness](#switch-harness), [change a setting on my machine only](#local-config)
- adapt the prompts: [fill a slot](overlay/prompts.md#slots), [write a prompt](overlay/prompts.md#write-a-prompt), [add a skill](overlay/prompts.md#skills), [replace a core prompt](overlay/prompts.md#replace-a-core-prompt)
- shape the work: [the pipeline](overlay/pipeline.md), [its steps](overlay/steps.md), [the steps graphs share](overlay/segments.md), [what a step hands off](overlay/steps.md#handoffs)
- plug in my tools:

| Page | What it sets |
|---|---|
| [Runner](overlay/runner.md) | Where the steps run: your machine, or [Coder](overlay/coder.md). |
| [Forge](overlay/forge.md) | Where the pull requests open and the checks run. |
| [Tracker](overlay/tracker.md) | The issues a feature starts from and moves. |
| [Records](overlay/records.md) | Where the runs' records are stored. |
| [Telemetry](overlay/telemetry.md) | Where a run's trace and session logs go. |

## What is in `.factory/`

Only the config is required:

```
.factory/
├── factory.config.ts      # the config
├── pipelines.ts           # the pipelines
├── factory.local.ts       # your own machine's settings, git-ignored
├── factory.lock.json      # written by bernard sync: commit it
├── README.md              # written by bernard sync: the links to the guides, at your version
├── prompts/<name>.ts      # your prompts, which the config and the pipelines import
└── scripts/<name>         # the scripts your command steps run
```

<details>
<summary>The files each harness gets</summary>

![The files each harness gets: .claude/ on Claude Code, .pi/ on Pi, .github/ on GitHub Copilot, and the lock file on all three.](assets/harness-files-light.svg#gh-light-mode-only)
![The files each harness gets: .claude/ on Claude Code, .pi/ on Pi, .github/ on GitHub Copilot, and the lock file on all three.](assets/harness-files-dark.svg#gh-dark-mode-only)

</details>

## Config

In `.factory/factory.config.ts`, this is enough to start:

```ts
import { defineConfig } from '@theodo/bernard/config'

export default defineConfig({
  harness: 'claude-code',
  project: { name: 'My project' },
  adapters: { forge: { type: 'github' } },
})
```

**Check it worked:** `bernard sync` writes your harness's files. An unknown field is an error, which it names.

Your editor shows what each field sets, and its default:

| Field | Default | What it sets |
|---|---|---|
| `harness` | required | `claude-code`, `pi` or `copilot`: the harness the project runs, and the files `bernard sync` writes. [How to pick](#switch-harness). |
| `project.name` | required | The project's name, as `project.name` in a prompt's context. |
| `project.language` | `English` | The language of deliverables: documents, review findings, PR text. Core instructions stay in English. |
| `paths.features` | `docs/features` | The root folder of feature documents: plan, tickets, and each ticket's record. |
| `paths.scratch` | `tmp/factory` | A folder for the steps' working files. Git-ignore it. |
| `models.<harness>` | on Claude Code only | The model of each tier: [below](#choose-the-models). |
| `claudeCode.trusted` | `[]` | What the Claude Code sessions may reach beyond the repo: [below](#trust-a-host-or-a-bucket). |
| `maintenance` | audits with pnpm or npm, and reads every source file | What the [maintenance](recipes/maintenance.md#choose-what-it-looks-at) audits and reads. |
| `dryRun` | a timer of 60 seconds | The command of the [dry run](recipes/dry-run.md#check-more-than-the-runner). |
| `defaultPipeline` | `default` without `.factory/pipelines.ts`, else none | The [pipeline](overlay/pipeline.md) `bernard run` uses without `--pipeline`. |
| `branches` | `feat/{feature}-{slug}`, `ticket/{feature}-{ticket}` | The names of the feature branch and of the ticket branch: [below](#name-the-branches). |
| `adapters.forge` | required | [Forge](overlay/forge.md) |
| `adapters.runner` | none | [Runner](overlay/runner.md): `bernard run` needs one. |
| `adapters.records` | `branch`, on `bernard/records` | [Records](overlay/records.md) |
| `adapters.telemetry` | JSON lines in `runs/` of `paths.scratch` | [Telemetry](overlay/telemetry.md) |
| `adapters.tracker` | none | [Tracker](overlay/tracker.md) |
| `slots` | the core's defaults | The text the prompts share, in `.factory/slots.ts`: [Slots](overlay/prompts.md#slots). A `required()` slot must be filled. |
| `ownSlots` | none | Your own slots, declared with `defineSlots`, for your prompts: [Write a prompt](overlay/prompts.md#write-a-prompt). |
| `skills` | none | The skills your developers call by hand, in `.factory/skills.ts`: [Skills](overlay/prompts.md#skills). |

The config file may also be `.mts`, `.js` or `.mjs`.

### Choose the models

A step or a subagent names a tier, `fast`, `balanced` or `deep`, and `models` maps it to a model of your harness. Claude Code has defaults, `haiku`, `sonnet` and `opus`:

```ts
models: { claudeCode: { deep: 'opus', effort: { deep: 'high' } } },
```

<details>
<summary>Effort, and tiers with no model</summary>

- `effort` sets the reasoning effort of each tier, from `low` to `max`; a step's own `effort` wins. Claude Code only: `models.pi` and `models.copilot` take none.
- `models.pi` and `models.copilot` have no default. A tier they leave out fails the load of the config for a step or a skill's subagent that names it: `"deep" has no model in models.pi`. A step's subagents are not checked: on GitHub Copilot, a step's subagent runs on the harness's default model, whatever its tier.

</details>

### Run on Google Vertex AI

On the local runner, Claude Code can run on your Google Cloud project instead of a token. Set, in the environment you run `bernard` from:

```sh
export CLAUDE_CODE_USE_VERTEX=1
export ANTHROPIC_VERTEX_PROJECT_ID=my-project
export CLOUD_ML_REGION=global
```

Pin the models too, as the default `opus` needs data sharing on Vertex:

- Claude 4.7+ and 5.x are served on the global endpoint or a multi-region one only.
- Pin each family with `ANTHROPIC_DEFAULT_OPUS_MODEL`, `ANTHROPIC_DEFAULT_SONNET_MODEL` and `ANTHROPIC_DEFAULT_HAIKU_MODEL`, or each tier with full ids:

```ts
models: { claudeCode: { fast: 'claude-haiku-4-5', balanced: 'claude-sonnet-5-5', deep: 'claude-opus-5-5' } },
```

`demo/scripts/maintain/vertex.sh` shows the mode, its refusals and its warning.

<details>
<summary>The variables the sessions get, and the check before a run</summary>

- Only `CLAUDE_CODE_USE_VERTEX=1` selects Vertex: `0`, `false` or an empty value read as not set. It needs `ANTHROPIC_VERTEX_PROJECT_ID`, else the run is refused.
- The sessions get each of these that is set, and no other: `CLAUDE_CODE_USE_VERTEX`, `ANTHROPIC_VERTEX_PROJECT_ID`, `CLOUD_ML_REGION`, `ANTHROPIC_VERTEX_BASE_URL`, `GOOGLE_APPLICATION_CREDENTIALS`, the three `ANTHROPIC_DEFAULT_*_MODEL`, `CLAUDE_CODE_AUTO_MODE_MODEL`, and every `VERTEX_REGION_<MODEL>`, which pins one model to its own region.
- `CLOUD_ML_REGION` is `global`, a multi-region such as `eu` or `us`, or a region such as `europe-west1`.
- Google's login comes from `GOOGLE_APPLICATION_CREDENTIALS`, the path of a key file, else from `gcloud auth application-default login` in your home.
- Vertex wins: an OAuth token, a saved token or an API key set too is not used, and `bernard run` says so.
- Before a run, the model of each tier is tried at once, each distinct model once. A 401, 403 or 404 refuses the run, one line per model: the key, the project's access to the model, or the model in that region. A 429 is a warning: the run goes on. Vertex never asks for a token at the terminal.
- Auto mode's classifier runs on a model of its own: set `CLAUDE_CODE_AUTO_MODE_MODEL` to one your project can use.
- The Coder runner does not support Vertex: `--forward GOOGLE_APPLICATION_CREDENTIALS` sends the path of the key, not the file.

</details>

### Trust a host or a bucket

A Claude Code session runs in [auto mode](https://code.claude.com/docs/en/permission-modes), where a classifier blocks what reaches beyond the task. Name in prose what it may trust, one entry per host, repo or bucket:

```ts
claudeCode: { trusted: ['Source control: github.example.com/acme'] },
```

<details>
<summary>What auto mode blocks</summary>

- It blocks sending a credential out, `curl | bash` or a force push, and the session goes on without it.
- The working directory and the repo's git remotes are trusted already. Your entries are added to the classifier's defaults.
- A session the account, the machine or its model keeps out of auto mode (a model older than 4.6) fails its step.

</details>

### Name the branches

A forge's push rule, such as GitLab's `^(feat|fix|chore)(/[a-zA-Z0-9._-]+)*$`, can refuse `ticket/<feature>-<ticket>`, so the overlay names the feature branch and the ticket branch with templates ([ADR-0077](adr/0077-who-names-the-branches-again.md)):

```ts
branches: { feature: 'feat/{feature}-{slug}', ticket: 'feat/{feature}.{ticket}' },
```

| Field | Default | Meaning |
|---|---|---|
| `feature` | `feat/{feature}-{slug}` | The feature branch. It holds `{feature}` once and ends with `{slug}`, the short name a step gives the feature, five kebab-case words at most. |
| `ticket` | `ticket/{feature}-{ticket}` | The ticket branch. It holds `{feature}` once and ends with `{ticket}`. |

- Until a step names the feature, its branch is the template cut at `{slug}`, its trailing `-`, `.`, `_` and `/` trimmed: `feat/<feature>`.
- Each name must be one git takes for a branch.
- The two kinds must not collide: `feat/{feature}-{ticket}` is refused beside the default feature template, since `feat/372-01` cannot be told from a named feature branch, and so is `feat/{feature}/{ticket}`, which git cannot hold beside `feat/<feature>`. `feat/{feature}.{ticket}` works.
- The records branch ([Records](overlay/records.md)) may not clash with the leading folder of either template.
- Change the templates between features, as the records branch: a run in flight keeps looking for the old names, and a resumed run finds neither.
- `demo/scripts/pipelines/branch-names.sh` shows a push rule refusing the default ticket name and accepting `feat/<feature>.<ticket>`.

## Switch harness

A team with developers on both Claude Code and GitHub Copilot picks `claude-code`: Copilot reads its files, and each Copilot developer sets it in their [local config](#local-config). Claude Code does not read Copilot's.

1. Set `harness` to `'pi'`, `'copilot'` or `'claude-code'` in the config.
2. On Pi and GitHub Copilot, map the tiers to models:

   ```ts
   models: { pi: { fast: 'anthropic/claude-haiku-5-5', balanced: 'anthropic/claude-sonnet-5-5', deep: 'anthropic/claude-opus-5-5' } },
   models: { copilot: { fast: 'claude-haiku-5.5', balanced: 'claude-sonnet-5.5', deep: 'claude-opus-5.5' } },
   ```

3. Run `bernard sync`. It writes the new harness's files and deletes the old one's. `.claude/settings.json` and `.pi/settings.json` lose only the factory's entries, and are deleted when nothing else is left in them. Commit both.

`bernard run` drives Claude Code and GitHub Copilot. A Copilot session reads its token from `COPILOT_GITHUB_TOKEN`, `GH_TOKEN` or `GITHUB_TOKEN`: a fine-grained personal access token with the _Copilot Requests_ permission.

## Local config

To run on another runner or harness than your team's, on your machine only, write `.factory/factory.local.ts`:

```ts
import { defineLocalConfig } from '@theodo/bernard/config'

export default defineLocalConfig({
  adapters: { runner: { type: 'local', worktree: { copy: ['.env'] } } },
})
```

Git-ignore it, with `factory.local.*` in `.factory/.gitignore`: `bernard init` does not create it. Only these keys may be set here:

| Field | What it changes on your machine |
|---|---|
| `harness` | The harness of the sessions `bernard run` and `bernard resume` start: your team's, or `copilot` when your team is on `claude-code`. |
| `models` | The models of those sessions' tiers. The subagents `bernard sync` writes keep the team's. |
| `adapters.runner` | Where the steps run. |

To run on GitHub Copilot in a team on Claude Code, map the tiers your steps name to its models:

```ts
export default defineLocalConfig({
  harness: 'copilot',
  models: { copilot: { fast: 'claude-haiku-5.5', balanced: 'claude-sonnet-5.5', deep: 'claude-opus-5.5' } },
})
```

<details>
<summary>What a local harness changes, and what it does not</summary>

- `bernard sync` and `bernard sync --check` never load this file: the generated files and `factory.lock.json` are the same on every machine. A Copilot session reads the skills of `.claude/skills/`.
- A harness that does not read the team's files fails at load: `.factory/factory.local.ts: the harness "pi" does not read the files rendered for the team's "claude-code" (allowed: claude-code, copilot)`.
- A tier a step names needs a model in `models.copilot`. The team's `effort` stays valid, and Copilot ignores it.
- On the Coder runner, a run goes on in a workspace, which has no local config: its sessions run on the team's harness, and `bernard run` says so. `bernard run --foreground` drives it from your machine, on your local harness: the workspaces then need the `copilot` CLI, which the reference template does not install.
- Let a step that still runs end before you change your local harness. A resume reads its session as one of the new harness, which fails: the step crashes and runs again.

</details>

<details>
<summary>How it merges with the team's config</summary>

- Plain objects merge key by key, the local value winning: a local runner sets only what differs. Arrays and scalars are replaced whole, so a local `worktree.copy` replaces the team's list.
- A local runner of another `type` than the team's replaces it whole. With the same `type`, it merges: `{ type: 'coder', local: true }` keeps the team's `template` and `repo`.
- The merged config is validated as a whole, so a bad local value fails like a bad team one.
- Any other key fails at load, naming the file and the key: `.factory/factory.local.ts: "adapters.forge" cannot be set locally (allowed: harness, models, adapters.runner)`.
- CI and Coder have no local file, but for the one the [maintenance workflow](recipes/maintenance.md) writes to run its steps in its own job.
- The file may also be `.mts`, `.js` or `.mjs`.

</details>
