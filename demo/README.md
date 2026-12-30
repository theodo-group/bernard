# Demo: the factory end to end, on a local Coder or the local runner

`bernard run` takes the **expense reports** feature of a small app from its validated plan to its ready-for-review pull request. Each step is a real Claude Code or GitHub Copilot session, in a Coder workspace on your machine or, with `--local`, in a git worktree.

```
bernard run
└─ feature
   ├─ plan         done beforehand
   ├─ tickets      splits the plan into tickets
   ├─ 01 (storage) implement → validate → merge → DONE
   ├─ 02, 03 (api) implement → lint → [validate ‖ code-review] ⇄ apply-review → human-review → merge → DONE
   ├─ 04 (spike)   measure → report → DONE
   ├─ 05 (storage) implement → validate → merge → DONE, reads the report of 04
   └─ downstream   ready-for-review → DONE
```

The app declares these graphs in [`.factory/pipelines.ts`](app/.factory/pipelines.ts). A ticket ends on `merge`, which shares its code, or on `report`, which shares what it learned: only the feature ends on `ready-for-review`. Every ticket starts from the feature's branch, once each ticket it depends on is `DONE` and has landed. Ticket 05 gets no code from the spike 04: its request's `reports` names the report of 04.

Once the run ends, the replay checks its trace:

- **Endings**: a ticket ended on `merge`, one on `report`, and the downstream on `ready-for-review`.
- **Reports**: ticket 05 started after the `DONE` of 04, from the feature's branch, and its request named the report of 04.
- **The lanes** of the parallel step, the **models** of the agent steps, and the **times** of the log lines.

## Run it

You need Docker, Node 24, pnpm, and the `coder` CLI unless you pass `--local`. A run takes from 30 minutes to over an hour, on your Claude subscription: the first one asks for a token with `claude setup-token`.

```sh
pnpm demo:up               # starts the local Coder; not needed with --local
pnpm demo:replay           # resets the app and runs the feature
pnpm demo:viewer           # follows the run on http://localhost:4321
pnpm demo:down             # stops everything; --purge deletes its state too
```

| Flag of `demo:replay` | What it does |
| --- | --- |
| `--local` | Runs in git worktrees instead of Coder |
| `--gates` | Makes the human gates wait for you, and prints the command that answers |
| `--resume` | Carries on a stopped run; add `--ticket 02 --approve` to answer a gate |
| `--harness copilot` | Runs the sessions on GitHub Copilot |
| `--pipeline bugfix` | Runs the app's second pipeline: from `develop`, a pull request per ticket |
| `--tracker jira\|github\|asana` | Starts from an issue of a local stub of that tracker |
| `--records mongodb` | Stores the records in a local MongoDB instead of on `bernard/records` |
| `--handoffs` | Prints each step's handoff |

- **A cheaper run**: `FACTORY_MODEL=sonnet pnpm demo:replay`.
- **Copilot** reads a fine-grained token with the _Copilot Requests_ permission from `~/.config/bernard-poc/copilot-token`, else takes the `gh` CLI's, which also reaches your repositories.
- **A second checkout** needs a Postgres of its own with `--local`: set `DEMO_PG` and `DEMO_PG_PORT`.
- **No forge**: the app's remote is a bare repository, `demo/.state/git/app.git`, and a pull request is a pushed branch.

## What it shows

`pnpm demo:replay` shows the main path. Each command below shows one feature on its own, without Coder or a Claude token, and fails when its claim is false. `pnpm demo:interventions` reads the records of a replay.

| Pipelines and prompts | |
| --- | --- |
| `demo/scripts/pipelines/pipelines.sh` | Several named pipelines in one project |
| `pnpm demo:graphs` | How the `tickets` step picks a graph for each ticket |
| `pnpm demo:per-ticket` | A pull request per ticket or per feature |
| `pnpm demo:dependency-reports` | How each graph ends, a ticket graph ending on `ready-for-review` refused, and a dependent that reads a report |
| `pnpm demo:analysis-only` | A pipeline that delivers no ticket |
| `pnpm demo:prompts` | Prompts, their params and their slots |
| `pnpm demo:branch-names` | Branch names a forge's push rule accepts |
| `pnpm demo:adr-review`, `pnpm demo:docs-demo`, `pnpm demo:viewer-graph` | The graphs this repo runs on itself |

| A human steps in | |
| --- | --- |
| `pnpm demo:decisions` | Keep or change an agent's decisions |
| `pnpm demo:inbox` | Answer a gate while the run goes on |
| `pnpm demo:allow` | Let a step write outside its scope, and read an agent's text on one line |
| `pnpm demo:block` | Block a ticket, then revive it |
| `pnpm demo:merged` | Record the merge of a pull request |
| `pnpm demo:interventions` | Export the human interventions |

| Follow a run | |
| --- | --- |
| `pnpm demo:preparing` | A run listed from its launch |
| `pnpm demo:live-attempt` | The last activity and the slow badge of a live step |
| `pnpm demo:started-by` | Who started a run |
| `pnpm demo:stop` | Stop a run from the viewer, then resume it |
| `pnpm demo:left` | A step that a stopped run left |
| `pnpm demo:missing-variables` | A launch refused for missing tracker variables |
| `pnpm demo:run-archive` | A trace that outlives its workspace |
| `demo/scripts/records/stopped-workspace.sh` | The workspace of a run that ends undone, stopped and never deleted; on Coder, `pnpm demo:replay --gates` leaves it running for 30 min, and `--resume --ticket 02 --approve` goes on in it, or starts it again once stopped |
| `pnpm demo:old-records` | Records an older version wrote |
| `pnpm demo:otel` | A run's spans in Jaeger |
| `pnpm demo:machine-usage` | The CPU time and the peak memory of an attempt |
| `pnpm demo:screenshots` | The viewer's screenshots, shot in Chromium |
| `demo/scripts/viewer-generated.sh` | *Nouveau run* on `maintenance`, with a generated name |

| Set up and maintain | |
| --- | --- |
| `pnpm demo:starters` | What `bernard init` writes for each forge |
| `demo/scripts/maintain/sync-hook.sh` | The hook that syncs after an edit of the overlay |
| `pnpm demo:scope-check` | The write scope check, and how it recovers from a git error |
| `pnpm demo:maintenance` | The daily maintenance pipeline, run with no feature: `maintenance-<date>`, then `maintenance-<date>-2` the same day |
| `pnpm demo:vertex` | Google Vertex AI as the Claude Code sessions' credential, and the check of each tier's model |
| `pnpm demo:optimise` | Improvements suggested from the records |
| `pnpm demo:review-bundle-names` | The review bundle of files with a tab, a quote, a line break or a pattern in their name |
