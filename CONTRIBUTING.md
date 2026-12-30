# Contributing

This guide is for changing the factory itself. To set it up in a project, start from [docs/getting-started.md](docs/getting-started.md).

## Set up

Node 24, pnpm, `jq`, `tmux`, `shellcheck` and a `timeout` that takes `-s` and `-k` (on macOS, `brew install coreutils`), then `pnpm install`, which also sets up the git hooks of [.githooks/](.githooks/). The integration tests run steps under both supervisors, attached and in a `tmux` session ([IDR](docs/idr/runner.md#supervisors-and-step-folders)), and runs in a run session: CI installs `tmux` for them. A project needs it in its Coder workspaces, and on its machine only with the local runner's `supervisor: 'tmux'` ([IDR](docs/idr/runner.md#the-run-session)). The tests and the Claude Code hooks of [.claude/settings.json](.claude/settings.json) need `jq`. One of them installs a worktree a session enters, `.factory/` included, so the sync hook ([IDR](docs/idr/overlay-and-harness-rendering.md#the-sync-hook)) renders an edit of `.factory/` there too: [the others](#style-rules) hold a session to the checks. To try your clone's CLI on a project, run `pnpm bernard <command> --cwd <project>`. To try it as a project gets it, `pnpm pack`, then `pnpm --dir .factory --ignore-workspace add -E <tarball>` from the project's root.

### Set this repo's variables

`bernard run` and `bernard view` read the ticket's repository and board from their environment. [.envrc](.envrc) sets them for everyone, through [direnv](https://direnv.net). Install direnv once on your machine, with `brew install direnv` or your package manager. No need to hook it into your shell: this repo's launcher, [.factory/bin/bernard](.factory/bin/bernard), runs the CLI through `direnv exec`, so each `bernard` command loads `.envrc` itself, wherever you launch it from.

`pnpm install` does the rest, in each clone and worktree: it runs `direnv allow` ([scripts/setup/allow-envrc.sh](scripts/setup/allow-envrc.sh)); a launch while `.envrc` is not allowed stops with direnv's error. It also installs `.factory/`, which sets up `.factory/node_modules/.bin/bernard`, the link to that launcher. `pnpm bernard` skips the launcher, and so `.envrc`. After a pull that changes `.envrc`, run it again.

Your own variables and secrets go in `.env`, at the root: git ignores it, and `.envrc` loads it last, so it wins. A `bernard view` already running keeps the environment it started with: restart it. Without direnv, the launcher runs the CLI as is: export the two variables of `.envrc` yourself.

## Checks

CI runs them on every pull request ([ci.yml](.github/workflows/ci.yml)):

```sh
pnpm lint                  # what holds even mid-work: Biome, shellcheck, and `file-size`; pnpm format fixes Biome's findings
pnpm typecheck
pnpm test                  # the unit tests, in a few seconds: the files share their modules, so no test leaves a module changed
pnpm test:int              # CI's job, not yours: the integration tests, *.int.test.ts: real git, fake CLIs, dist/bin.mjs and the viewer's page in dist/viewer/, which each run builds first, in minutes
pnpm test:int <path> -t <name>  # a subset. No `--`: vitest ignores the files after it
pnpm test:int:all          # every one, from a Claude Code session, which is refused `pnpm test:int` with no path
pnpm check                 # what holds once a change is complete, in parallel: the checks of `scripts/checks/`
pnpm check <name>…         # some of them, such as the red ones
pnpm docs:diagrams         # redraws docs/assets/*.svg from packages/docs/diagrams/sources/
pnpm docs:screenshots      # CI's job, not yours: only the runner's pixels are committed (screenshots.yml: `check` on a pull request, `update` on main)
```

Read the checks in [scripts/checks/](scripts/checks/) themselves to learn what each one proves.

- [run.sh](scripts/checks/run.sh) runs them: a line grows as each one ends, then comes the output of the red ones. A check never changes a committed file.
- The ones that compare with a base take `origin/main`, or `--base <ref>`. They compare with the commit the branch left it at.
- `slow:` names the slowest check once a run takes over 10 seconds. Split that check or speed it up; if neither works, leave it to CI.
- CI alone runs two more: [adrs.ts](scripts/checks/adrs.ts), as a `Proposed` ADR is refused only at the merge, and [package.sh](scripts/checks/package.sh), which installs the package in a project outside this repo.

A feature run of the factory runs `pnpm test:int` once, in the `int-tests` step of its downstream ([.factory/scripts/int-tests.sh](.factory/scripts/int-tests.sh)): its other steps run the other checks, and an integration test only by its file.

CI runs the integration tests in three jobs, the viewer's in one (`pnpm test:int packages/viewer/`) and the others in two shards, and the other checks in a fourth. The viewer's browser tests skip on a machine without Playwright's Chromium. CI and the workspace image set `REQUIRE_CHROMIUM`, so there a missing browser fails them.

The three jobs skip their tests on a change that holds only Markdown, or only comments and formatting in `.ts`, `.tsx`, `.mjs` and `.js` files ([scripts/comments-only.ts](scripts/comments-only.ts)). A comment in any other file runs them, as does any change to `core/`, `.claude/` or `fixtures/`.

CI also watches how long the tests take, `unit` for `pnpm test` and `int-viewer`, `int-1` and `int-2` for the three jobs of `pnpm test:int`. Each push to main appends a row per suite to `test-durations.csv` on the `metrics` branch: the wall time of the run, the durations of its tests summed, their count and the slowest one ([scripts/record-test-durations.sh](scripts/record-test-durations.sh)). A pull request fails when a suite's run takes more than the larger of 35% and 3 s over the median of main's last 20 runs of that suite (main's own runs vary by about 25% from one runner to the next), each scaled to the pull request's number of tests so that adding tests is not a slowdown, when the unit suite takes more than 2 min, or when a unit test takes more than 2 s: a test that needs longer spawns something, and belongs in a `*.int.test.ts` file ([scripts/test-durations.ts](scripts/test-durations.ts)). To see the trend, `git show origin/metrics:test-durations.csv`.

An integration test that drives the CLI builds its project with `cliProject` ([packages/cli/test/helpers/projects/cli-project.ts](packages/cli/test/helpers/projects/cli-project.ts)): a git project with its overlay and a bare `origin`, a fake `claude` the test scripts, whose sessions hang, answer `blocked` or write files, and `bernard` and `start`, which run `dist/bin.mjs` in a process group of their own. Its project is a copy of one built once per config, and its PATH finds the real `git` before macOS's `/usr/bin/git`, a shim that starts it in a second process. The test's end kills those groups, then removes the project, unless the test failed. A run stalls as soon as nothing but a human can move it on: let it stall rather than kill it, and kill one only once each of its tickets is at rest but the session that hangs on purpose, as `reached` on `bernard status` tells: it fails at once when the run ends first.

A test waits on an event, never on a time limit of its own, so that a loaded machine makes it slow and not red. The waits are in `@bernard/testing/waits`, and those on a run, a file or a process in [packages/cli/test/helpers/runs/changes.ts](packages/cli/test/helpers/runs/changes.ts) and [processes.ts](packages/cli/test/helpers/machine/processes.ts). Vitest's limit, the same for tests and hooks, only stops a hang: the error of the test then says what it was waiting for, and for a `beforeAll` or an `afterAll`, a second error, on the file, does.

When `sync` fails, run `pnpm sync:all`; when `docs` fails on the pipeline, `pnpm docs:pipeline`, on a diagram `pnpm docs:diagrams`. Commit what they write. When it fails on a guide's shape, rewrite the paragraph as a list or a table, or list its page and heading in `ALLOWED` in `packages/docs/diagrams/check-guides.ts`. When `site` fails on a link, fix the link: [packages/docs/README.md](packages/docs/README.md) says how the site reads them.

### Style rules

The style is in the checks, not in this guide, and each error says what to do instead: [biome.json](biome.json), the Biome plugins of [scripts/biome/](scripts/biome/), and [scripts/checks/](scripts/checks/). A Claude Code session meets them as it works:

Read the hooks in [scripts/hooks/](scripts/hooks/) and [.githooks/](.githooks/) to learn what runs when a session edits a file, stops or commits.

Biome's `noSecrets` sees a secret in the strings of the code only: CI looks for one in every file and commit, with gitleaks.

A new rule goes in a check rather than in prose. A Biome plugin comes with a case in [lint-rules.int.test.ts](packages/cli/test/repo/checks/lint-rules.int.test.ts), as Biome skips one it cannot run without failing.

## Tests

A test in a package's `test/` is named after the behaviour (`feature-run.test.ts`), never after a file. Types-only files, schemas-only files and the viewer's `.tsx` components have no test of their own. A new test goes beside its source unless it spans several files.

The builders and doubles several packages need live in `@bernard/testing` ([packages/testing/](packages/testing/)), a private devDependency of `render`, `orchestrator`, the harnesses, `telemetry`, `viewer` and `cli`: `aBlockedTicket()`, `aStepRequest()`, `aPipeline()`, `fakeRunner()`, `tempFolder()`. A factory takes a partial override, so a test spells out only what its rule is about. Helpers only the CLI needs stay in `packages/cli/test/helpers/`, one folder per kind: `projects/`, all built on `git-project.ts`, `fakes/`, `records/`, `runs/`, `machine/`, and `suites/` for the tests several adapters share.

### Demo scripts

A demo script fails by itself when its claim is false, and has no test of its own: it ends on an explicit `exit 1` when the output it checks is wrong. A demo that needs Docker, Coder, a token or Chromium declares it in `needs` of the `write` handoff, one of `docker`, `coder`, `claude-token`, `copilot-token` and `chromium`, and is `not-run`, with the reason, where one is missing. A `not-run` demo does not block its ticket: the feature's pull request lists it, with its reason.

## The viewer's texts

The viewer shows each text in English and French, from the catalogues of [packages/viewer/src/i18n/locales/](packages/viewer/src/i18n/locales/). [docs/idr/viewer-texts.md](docs/idr/viewer-texts.md) holds their rules.

To add a text:

1. Write its key in English, in the area of its page (`home.`, `feature.`, `project.`…) and the file of `en/` that holds it, in `camelCase`. A count is one key with the plural suffixes, `_one` and `_other`.
2. Write its translation under the same key in the same file of `fr/`, with the same `{{variables}}`, and the French plural forms `_one`, `_many` and `_other`.
3. Read it in the component with `const { t } = useTranslation()` and `t('home.title')`, the key written whole.
4. Run `pnpm check viewer-texts`: it names each key a language misses, each key nothing uses and each text still written in a component.

To add a language:

1. Copy the folder `en/` and `en.ts`, which merges its files, to the language's id (`de/`, `de.ts`), and translate each text. Give each plural the forms `Intl.PluralRules` names for it: `pnpm check viewer-texts` lists the missing ones.
2. Add one line to `LANGUAGES` in [packages/viewer/src/i18n/languages.ts](packages/viewer/src/i18n/languages.ts): its id, its own name and its catalogue. The switch in the header shows it.

A translator who does not use Git fixes a text in a pull request too: open the file that holds it on GitHub, edit it with the pencil button, and propose the change, which opens the pull request. No translation platform is set up until a third language or a first outside translator ([ADR-0083](docs/adr/0083-how-the-viewers-texts-are-translated.md)).

## Run the factory on this repo

`bernard run` runs each ticket in a workspace of a local Coder, cloned from `main` on GitHub: a ticket's changes to the factory reach the workspaces once merged. The runner sets `local: true`, so the run starts that Coder in Docker, signs the Coder CLI in to it and pushes the reference template as `ai-mod-factory` ([docs/overlay/coder.md](docs/overlay/coder.md#run-a-local-coder)), with the image of [.factory/coder/Dockerfile](.factory/coder/Dockerfile): `tmux`, `shellcheck`, which `pnpm lint` runs, and the Chromium of pnpm-lock.yaml's Playwright, which the viewer's screenshot tests require there (`REQUIRE_CHROMIUM=1`). A change to that Dockerfile, or to the reference template, reaches the Coder at the next run, and each workspace before its next step ([IDR](docs/idr/runner.md#coder-workspaces)).

[Set this repo's variables](#set-this-repos-variables) first. This repo's `.factory/` runs bernard from its source, through the `.factory/node_modules/.bin/bernard` that `pnpm install` sets up.

```sh
export GH_TOKEN="$(gh auth token)"   # the workspaces clone, push and open pull requests with it, and the run moves the ticket: it needs the `project` scope, `gh auth refresh -s project`
export CLAUDE_CODE_OAUTH_TOKEN="$(cat ~/.config/bernard/claude-oauth-token)"
.factory/node_modules/.bin/bernard run <issue> --forward CLAUDE_CODE_OAUTH_TOKEN --forward GH_TOKEN
.factory/node_modules/.bin/bernard attach issue-<issue>   # follows the run in this terminal; Ctrl+C leaves it, the run goes on
.factory/node_modules/.bin/bernard view    # follows it on http://localhost:4321, once `pnpm build` built the viewer and the docs; it warns when the viewer's source changed since
```

On Coder, the run goes on in the feature's workspace, `issue-<issue>-plan`, in its run session: `bernard run` returns once it started there, and the run outlives your terminal. That workspace's environment must hold the credentials: the template passes `GH_TOKEN` as it was when pushed, and no Claude Code credential. `--forward <NAME>` forwards one from your environment, where it wins over the workspace's. `--foreground` drives the run in your terminal instead.

The sessions get one Claude Code credential: on the local runner, Google Vertex AI when `CLAUDE_CODE_USE_VERTEX=1` ([docs/overlay.md](docs/overlay.md#run-on-google-vertex-ai)), else `CLAUDE_CODE_OAUTH_TOKEN`, else the token saved in `~/.config/bernard/claude-oauth-token`, else `ANTHROPIC_API_KEY`. On the local runner, `bernard run` tries it with a one-turn session first. One the API rejects, or none at all, starts `claude setup-token` at a terminal, offers to save the pasted token, and refuses the run without one. A workspace whose agent is not ready within 5 minutes stops the run, with the `coder` command that fixes it, and one whose agent missed the Coder's connection timeout stops it at once.

The run moves the ticket on the board as it goes on ([docs/github.md](docs/github.md#moved-by-bernard)). Both your machine and the workspace need the two `GITHUB_TRACKER_*` variables: [.envrc](.envrc) sets them on your machine; the workspace has them from the image of [.factory/coder/Dockerfile](.factory/coder/Dockerfile).

To run on your machine without Coder, set `adapters.runner` in `.factory/factory.config.ts` to the local runner ([IDR](docs/idr/runner.md#the-local-runner)): `{ type: 'local', worktree: { setup: 'pnpm install --frozen-lockfile' } }`. The feature and each ticket then run in a git worktree under `tmp/factory/worktrees/`, from your local `main`, or the remote's when it is ahead, and your checkout is left as it is. The run session is then a process of its own in your checkout, a `tmux` session with `supervisor: 'tmux'`, with your environment: no `--forward` needed.

To work on the viewer itself, `pnpm dev:viewer` serves it with Vite on the runs in `tmp/factory/runs`, or in the folder `BERNARD_RUNS` names ([packages/viewer/README.md](packages/viewer/README.md)).

To work on the documentation, `pnpm dev:docs` serves the site live on http://localhost:5173/docs/, and `pnpm dev` serves it with the viewer on http://localhost:4321, where the viewer's dev server proxies `/docs` to it. Its pages are the markdown of this repo; a new page goes in the sidebar ([packages/docs/README.md](packages/docs/README.md)).

## Layout

```
bernard/
├── core/                     # the scripts the core's prompts run, and the reference Coder template
├── packages/
│   ├── contracts/            # Zod schemas: overlay config, pipeline, step handoffs; prompts, slots, subagents, and the core's own in src/core/
│   ├── orchestrator/         # the state machines that drive the pipeline, and the records they replay
│   ├── render/               # the skills a config declares, and their subagents → neutral skill and agent files
│   ├── harness-claude-code/  # Claude Code's native files, and its headless driver
│   ├── harness-pi/           # Pi's native files
│   ├── harness-copilot/      # GitHub Copilot's native files, and its headless driver
│   ├── telemetry/            # the telemetry port, its default adapter (JSON lines on disk), and the run list the viewer and the menu bar read
│   ├── viewer/               # the run viewer's page, and its server on the telemetry port
│   ├── docs/                 # the documentation site: VitePress, on the markdown of this repo
│   └── cli/                  # bernard init | sync | pipeline | slots | run | resume | status | view, and the adapters
├── fixtures/                 # reference projects for the render tests, and a starter overlay per forge
├── demo/                     # a feature delivered end to end, on a local Coder or locally
├── scripts/                  # the repo's checks and dev scripts
└── docs/                     # the guides, the pipeline, the IDRs and the ADRs, which packages/docs renders
```

- The adapters live in `packages/cli/src/adapters/`, one folder per tool ([IDR](docs/idr/ports-and-adapters.md)).
- The ports, and the logic their adapters share, stay beside them, such as `packages/cli/src/runners/` and `packages/cli/src/trackers/`.
- The JSON lines telemetry sits next to its port in `packages/telemetry/`, and the run list, with what is derived from it, in `packages/telemetry/src/runs/`.

## The package

The root of this repo is the one package projects install, `@theodo/bernard` ([IDR](docs/idr/packaging-and-process.md#the-package)). `pnpm build` bundles `packages/*` into `dist/` with tsdown ([tsdown.config.ts](tsdown.config.ts)), and builds the viewer's page into `dist/viewer/` with Vite: its React packages are the viewer's `devDependencies`, inputs of that build, never installed by a project. It then builds the documentation site into `dist/docs/` with VitePress, a `devDependency` of `packages/docs` likewise. The package ships all three; `files` in `package.json` adds `core/` and the starter overlays. A project's config imports two modules: `@theodo/bernard/config`, the builders (`defineConfig`, `definePipelines`, `agent`, `definePrompt`, `defineSlots`, `defineAgent`), and `@theodo/bernard/prompts`, the core's prompts, `coreSlots` and `coreReviewers`, from [packages/contracts/src/core/core.ts](packages/contracts/src/core/core.ts). The CLI finds them, and `core/`, through [packages/cli/src/package.ts](packages/cli/src/package.ts), from its source as from `dist/`.

A config field goes in the schema of [packages/contracts/src/config.ts](packages/contracts/src/config.ts), or of `pipeline/pipeline.ts` or `step/step.ts`, and in `FactoryConfigInput` of `config/config-input.ts`, or `PipelineInput` of `pipeline/pipeline-input.ts`, the documented types a project writes against, in `.factory/factory.config.ts` or in `.factory/pipelines.ts`: a type test fails while they differ. The schema keeps the validation and the defaults, and the written type the docs: a field's default is stated in its doc, since a type cannot carry it.

An adapter, code tied to one outside tool, goes in `<package>/src/adapters/<tool>/`, one folder per tool ([IDR](docs/idr/ports-and-adapters.md#where-an-adapter-lives)). [bin.ts](packages/cli/src/bin.ts) wires them, through `createRunner`, `createRecords`, `createRecordReads`, `createTracker` and `createForge`, so a new adapter is a folder, its config and its wiring there. A file holds one concept, named by the file: its type, its schema and the functions that act on it. Utils files are exempt, and a file that needs a section comment to separate two ideas is two files. One the checks find too long is split by concept, each function going to the file of what it acts on. A folder holds one category, named by the folder: when `folder-size` refuses a new file, sort the whole folder into subfolders, and merge the files that turn out to do the same thing.

## Release

A version is published on npm, and a GitHub release of this repo holds its notes ([IDR](docs/idr/packaging-and-process.md#a-release)).

1. On a branch, run `pnpm release` and pick the next version. It writes it to `package.json`, adds its section to [CHANGELOG.md](CHANGELOG.md) and runs `pnpm sync:all`, so the lock files record it.
2. Fill the section from what was merged since the last version, with the `git log` command it prints, for the developers and the agents of the projects that upgrade. `pnpm check changelog` fails while a part is empty.
   - **Upgrade**: the ordered steps to follow in `.factory/`, with a before and an after when a field changes, or "Nothing to change."
   - **Highlights**: what a project can now do, each with its config field or command. Leave out what only changes this repo.
   - Link the guides on GitHub at the version's tag: the section is also read in the package and in the GitHub release.
3. Commit, open a pull request, and merge it.

That is all: don't create a tag, and don't publish by hand. Once merged, the [Release workflow](.github/workflows/release.yml) sees a version with no tag yet: a merge that leaves the version as it is releases nothing. It checks the changelog and the package, rewrites the README for npm ([packages/docs/README.md](packages/docs/README.md#home-page-and-skim-shape)), publishes the tarball `pnpm pack` writes on npm with npm's trusted publishing, installs the version from npm as a project does, then creates the GitHub release and the tag `vX.Y.Z` on the merge commit. A version with a suffix, such as `-beta.0`, is a pre-release, under the dist-tag `next`; any other under `latest`. A run that failed before the tag finishes the release when its failed jobs are run again.

## How a run fits together

```
┌─ the machine that runs bernard ──────────────────────────────────────┐
│  CLI  packages/cli        the run's trace, to the telemetry port:    │
│        │                  for humans and bernard view, never replayed│
│        ▼                                                             │
│  orchestrator  packages/orchestrator, no I/O: the machines, the      │
│                record's lines, and their replay on resume            │
│        │ StepRunner port                     │ AppendRecord port     │
│        ▼                                     ▼                       │
│  runner adapters  packages/cli/src/adapters/: coder/, local/, over   │
│                  the git scripts of runners/git.ts                   │
└────────┬─────────────────────────────────────────────────────────────┘
         │ bash, or coder ssh
┌─ a working copy per ticket, and one for the feature ─────────────────┐
│  local: a git worktree · coder: a workspace                          │
│  a step     a harness session or a command: writes within its write  │
│             scope, and its handoff in .pipeline/<ticket>/<step>-<n>/ │
│  .pipeline/ is git-excluded: no code branch holds a record           │
└────────┬─────────────────────────────────────────────────────────────┘
         │ git push, if the branch has an upstream · git fetch, on resume
┌─ the project's remote ───────────────────────────────────────────────┐
│  the records, on bernard/records, written through the records port,  │
│  one clone per feature here · the code, on the configured names      │
│  a run's trace, on bernard/runs, with the branch telemetry adapter   │
└──────────────────────────────────────────────────────────────────────┘
```

The decisions behind it: ports (ADR-0004), write scopes (ADR-0014, [IDR](docs/idr/write-scope.md)), records (ADR-0063, ADR-0020). An agent step's prompt is written from the loaded config when its session starts, and handed to the session by the harness's driver ([IDR](docs/idr/overlay-and-harness-rendering.md#where-a-prompt-goes)). `bernard sync`, the other half, renders the skills the config declares into the harness's files.

## How a change lands

- **A ticket** on the project board: [docs/github.md](docs/github.md).
- **The vocabulary** of [CONTEXT.md](CONTEXT.md), whose terms live in `docs/glossary/`.
- **An ADR** in [docs/adr/](docs/adr/), written with the `/adr` skill, for a decision that is hard to reverse: one decision and its reasons. A later ADR that reverses it supersedes it. In a run, only the `plan` step writes one, as `Proposed`, and the `adr--review` gate stops the `feature` upstream before the tickets are split: approve it and `adr--accept` switches the ADR to `Accepted`; request changes and `plan` reworks the plan and the ADR with your feedback; or rework both by hand on the feature branch, push, then approve ([recipe](docs/recipes/graphs.md#have-a-human-accept-an-adr-before-the-tickets)). Any other step that meets such a decision returns `blocked`.
- **An IDR** in `docs/idr/`, written with the `/idr` skill, in every change that alters a rule of how the factory is built: the rules of a subject as they stand today, rewritten in place. It is written with the code or after it, by the `docs-demo` graph. Code is reviewed against the IDRs, and an ADR is read for the reasons.
- **Code with its consumer**: a contract, schema or helper comes in with the production source that uses it, and the baseline of `knip.json` only shrinks ([IDR](docs/idr/packaging-and-process.md#when-code-lands)).
- **The guides** in `docs/` and the starters in [fixtures/starters/](fixtures/starters/) follow every change a project sees.
- **The rules** of [CLAUDE.md](CLAUDE.md), for humans too.
- **Core prompts** in English, following [core/README.md](core/README.md).
- **Commits** merged after peer review with CI green.
- **Under the Apache License 2.0**, like the rest of the repo ([LICENSE](LICENSE)): no CLA to sign, no DCO sign-off, and you keep the copyright on your change ([IDR](docs/idr/packaging-and-process.md#open-source)).
