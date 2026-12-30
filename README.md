# Bernard the taktician

<p align="center">
  <img src="./docs/assets/bernard.svg" alt="Bernard the taktician, the hermit crab" width="180">
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@theodo/bernard"><img src="https://img.shields.io/npm/v/@theodo/bernard" alt="npm version"></a>
  <img src="https://img.shields.io/node/v/@theodo/bernard" alt="Node version">
  <img src="https://img.shields.io/npm/l/@theodo/bernard" alt="License">
</p>

Bernard is an agentic factory: a shared core that each project adapts to its own context. Coding agents take a feature from its specification to pull requests ready for your team's review, one fresh session per step. It is in alpha: [Status](#status) says what works today.

![The factory's structure: the core and a project's overlay reach the harness, as each step's prompt at its launch and as the skills bernard sync renders.](docs/assets/factory-structure-light.svg#gh-light-mode-only)
![The factory's structure: the core and a project's overlay reach the harness, as each step's prompt at its launch and as the skills bernard sync renders.](docs/assets/factory-structure-dark.svg#gh-dark-mode-only)

## Where to start

| You want to | Read | Then run |
| --- | --- | --- |
| Set up the factory in your project | [Getting started](docs/getting-started.md) | `bernard init && bernard sync` |
| Write an overlay | [The overlay](docs/overlay.md) | `bernard sync --check` |
| Run a feature | [Demo](demo/README.md) | `bernard run <feature>` |
| Look up a word | [CONTEXT.md](CONTEXT.md) | |
| Contribute | [CONTRIBUTING.md](CONTRIBUTING.md) | `pnpm install && pnpm lint && pnpm test` |

The guides ship with the package: `bernard view` serves them on http://localhost:4321/docs/, for the version your project pins.

## Why

Teams that deliver with coding agents each write their own factory: the prompts and agents that drive them. The generic know-how gets mixed with each project's context, and the copies drift apart. Bernard keeps the two apart:

- The **core**, this package, holds the generic know-how: cutting a feature into tickets, implementing a ticket, reviewing it, landing it or opening its pull request. It is shared and versioned.
- A project's **overlay**, in its own `.factory/` folder, holds its context: the stack, the domain vocabulary, the tracker, the forge.
- Each step's session starts on the project's **harness**, [Claude Code](https://docs.claude.com/en/docs/claude-code), [Pi](https://github.com/badlogic/pi-mono) or [GitHub Copilot](https://docs.github.com/copilot/how-tos/copilot-cli), with its **prompt**: a core one, adapted by the overlay's slots, or the project's own.
- `bernard sync` renders the skills the project's developers call, and the ones its interactive steps carry, into the harness's files.

## How a feature runs

1. **Upstream**: the steps your project declares to write the feature's documents, such as research, a spec, its review and a plan. The core ships none of them: your overlay brings their prompts.
2. **Tickets**: the last upstream step, `tickets`, cuts the feature into tickets from the documents in its folder and from its tracker issue, when it has one. A pipeline that declares no upstream runs this step alone.
3. **Delivery**: each ticket goes along a graph of steps: implementation, validation, code review, then an ending. `merge` lands the ticket, `ready-for-review` opens its pull request and makes it ready, `report` lands no code.
4. **Downstream**: once the tickets are done, the feature's own graph opens one pull request for your team to review, or lands the feature.

An analysis that delivers no ticket, such as an audit, has no `tickets` step: its upstream ends the feature on an ending, with no delivery and no downstream ([how](docs/overlay/pipeline.md#end-the-feature-without-tickets)).

`bernard init` declares the smallest upstream with a plan, which you write in conversation with your harness:

```ts
upstream: {
  start: 'plan',
  steps: {
    plan: interactive(plan(), { description: 'Plan a feature with the developer.', onPass: 'tickets' }),
    tickets: agent(tickets(), { onPass: 'DELIVER' }),
  },
},
```

A step is an agent step, a session on a prompt, a command, a gate, a segment call, or a parallel step that runs its lanes at once: five kinds.

A human reviews at a gate. A gate can instead decide on its own and log its decision, so a project goes fully autonomous once its quality holds. [The pipeline](docs/pipeline.md) draws the default, and [the overlay](docs/overlay/pipeline.md) reshapes it.

## Install

You need Node 24, pnpm, git, and your project's harness. From your project's root:

```sh
mkdir .factory
pnpm --dir .factory --ignore-workspace add -E @theodo/bernard@latest
alias bernard=.factory/node_modules/.bin/bernard   # in your shell profile: each project runs the version it pins
bernard init --harness claude-code --forge github --name "My project"
bernard sync
```

Commit `.factory/` and the harness's folder, `.claude/` here. [Getting started](docs/getting-started.md) goes on from there: the slots to fill, the forge to sign in to, the CI check.

## Usage

| Command | What it does |
| --- | --- |
| `bernard sync` | Renders the skills the config and its interactive steps declare into the harness's files. `--check` fails in CI when they differ. |
| `bernard slots` | Lists the slots of the prompts: what to put in each, whether you fill it, and which steps read it. |
| `bernard run <feature>` | Starts a feature through the pipeline in its run session, and returns. A tracker key, such as `DATA-12`, starts it from that issue. |
| `bernard status` | Shows where each feature and its tickets stand. |
| `bernard resume <feature>` | Answers what a stalled run waits on, and the run goes on in its run session. |
| `bernard attach <feature>` | Follows the feature's run session until the run ends. Ctrl+C leaves attach only. |
| `bernard view` | Follows and drives the runs in the browser, and serves the guides. |
| `bernard interventions export` | Exports the human interventions the records hold, counts only, as CSV or as one HTML page for a deck: the file the viewer's _Export_ button downloads. |

- **`bernard run --pipeline maintenance`** names the feature itself, `maintenance-<date>`, as on `optimise` and any pipeline whose `feature` is `generated`.
- **`bernard run --fresh`** starts again from the base branch, records included. With `-t <ticket>`, it starts that ticket afresh and keeps the rest of the feature.
- **`bernard resume`** answers with `--approve`, `--request-changes`, `--merged`, `--retry` (`--from <step>` for a ticket), `--allow` or `--answer`. While a process drives the feature, a gate's answer or a retry goes to its inbox, which that process takes within a tick.

`bernard --help` lists every command, and `bernard <command> --help` the guide of one, with its flags. A mistyped command prints a few lines, its error and its synopsis, rather than the whole usage. At a terminal, a bare `bernard` picks the command, and each command asks for what it leaves out.

## Status

What works today:

- The whole pipeline, run as Claude Code or GitHub Copilot sessions, locally in a git worktree per ticket or in a [Coder](https://coder.com/) workspace per ticket.
- `bernard sync` for Claude Code, Pi and GitHub Copilot, with starter overlays for GitHub, GitLab and Azure DevOps.
- A run resumed from the records it commits on the project's `bernard/records` branch, and parked with `bernard block`.
- A tracker, Jira Cloud, GitHub issues or Asana, which can create the tickets' issues, the run viewer, and OpenTelemetry traces ([observability](docs/observability.md)).
- The `maintenance` pipeline: a daily CI job that turns vulnerable dependencies, forgotten review comments and code hygiene into small pull requests ([recipe](docs/recipes/maintenance.md)).
- The `dry-run` pipeline: a single timer step that tests a project's setup, or a command of yours ([recipe](docs/recipes/dry-run.md)).
- The `optimise` pipeline: the causes that cost the most attempts in the features that ended become a pull request of changes to the overlay ([recipe](docs/recipes/operate.md#suggest-improvements-to-your-overlay-from-past-runs)).

What is planned:

- A Pi driver for `bernard run`.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) holds the setup, the checks, the repo's layout and how a run fits together. The decisions are recorded in [docs/adr/](docs/adr/).

## License

[Apache License 2.0](LICENSE), copyright Theodo Group (see [NOTICE](NOTICE)).
