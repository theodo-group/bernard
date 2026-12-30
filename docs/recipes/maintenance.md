# Clean up the project every day

The core's `maintenance` pipeline looks for the upkeep no feature does, and opens a small pull request per ticket that has work:

```sh
bernard run --pipeline maintenance
```

It names the feature after the pipeline and the UTC date, such as `maintenance-2026-11-17`, prints it and asks nothing, at a terminal or not.

| Kind | Ticket graph | Its prompt | What its pull request does |
|---|---|---|---|
| Vulnerabilities | `vulnerabilities` | `upgradeDependencies` | Upgrades the dependencies your audit reports, by the smallest step. |
| Stale review comments | `review-comments` | `addressComments` | Applies the comments left unresolved on merged pull requests. |
| App hygiene | `app-hygiene` | `improveApp` | Fixes small security, performance and stability issues in the code changed lately. |
| Test hygiene | `test-hygiene` | `improveTests` | Makes the tests changed lately shorter and clearer. |

To change what a ticket fixes and how, fill [the slots](../overlay/prompts.md#slots) of these prompts:

- `hygiene.rules.app` and `hygiene.rules.tests`: what a hygiene ticket fixes.
- `hygiene.reading`: how it reads its files.
- `maintenance.ticket`: how the other tickets are fixed.

Each ticket is fixed and reviewed, then its pull request waits for your team, and the ticket ends on a report: nothing merges on its own. A day with nothing to do ends with no ticket.

## Run it in GitHub Actions

`bernard init --forge github` wrote `.github/workflows/maintenance.yml`, which runs it every day at 3:00 UTC. Add its secrets to the repository:

| Secret | What it is |
|---|---|
| `BERNARD_GH_TOKEN` | A fine-grained personal access token on this repository. |
| `CLAUDE_CODE_OAUTH_TOKEN` or `ANTHROPIC_API_KEY` | On Claude Code: the token `claude setup-token` prints, or an API key. Or [Vertex](../overlay.md#run-on-google-vertex-ai)'s variables, with a Google login. |
| `COPILOT_GITHUB_TOKEN` | On GitHub Copilot: a fine-grained token with the _Copilot Requests_ permission. |

`BERNARD_GH_TOKEN` needs:

- **Read and write:** _Contents_, _Pull requests_ and _Workflows_.
- **Read:** _Actions_ and _Commit statuses_.
- **Read, on the organization:** _Projects_, when your [tracker](../overlay/tracker.md) is GitHub: each run checks its board.

**Check it worked:** start the workflow by hand from the _Actions_ tab. It ends green, with a pull request per ticket that changed something.

> [!WARNING]
> The sessions read review comments, and hold the workflow's tokens. On GitHub, only the comments of the repository's owner, members and collaborators are read. Still, give `BERNARD_GH_TOKEN` access to this repository only, and review the pull requests before you merge them.

<details>
<summary>Why not the workflow's own GITHUB_TOKEN</summary>

GitHub starts no workflow on what that token pushes, so the pull requests would wait for checks that never run.

</details>

<details>
<summary>What your project may have to add to the workflow</summary>

- **What your checks need:** a service such as a database, another runtime, or your dependencies' registry token.
- **What sets up a working copy:** the job runs the steps on the local runner, whatever your team's runner is. It writes `.factory/factory.local.ts` for that, which keeps none of your `adapters.runner` settings when that runner is another one. Put there the [`worktree.setup`](../overlay/runner.md) your project needs.
- **The variables of your tracker or your records store**, in the `env` of the last step.
- **A time limit:** a job stops after 6 hours on GitHub's runners.

</details>

## Choose what it looks at

With a `pnpm-lock.yaml` or a `package-lock.json` and tests in the usual places, there is nothing to set. Otherwise, in `.factory/factory.config.ts`:

```ts
maintenance: {
  audit: './scripts/audit.sh',
  app: ['src/**'],
  tests: ['tests/**'],
  exclude: ['src/generated/**'],
},
```

| Field | Default | What it sets |
|---|---|---|
| `audit` | `pnpm audit` or `npm audit`, for each lockfile | The command that audits your production dependencies. |
| `app` | The source files of the usual languages | The globs of your app code. |
| `tests` | `*.test.*`, `*.spec.*`, `*_test.*`, `test_*.py`, and the `test`, `tests` and `__tests__` folders | The globs of your tests. They win over `app`. |
| `exclude` | `[]` | What it leaves alone, lockfiles included. |

Your `audit` command exits `0` and prints the advisories as JSON:

```json
[
  {
    "package": "django",
    "severity": "high",
    "title": "SQL injection in QuerySet",
    "url": "https://example.com/advisory",
    "fix": "django 5.1.4",
    "broughtBy": ["django"]
  }
]
```

- `severity` is `info`, `low`, `moderate`, `high` or `critical`. The ticket takes every critical and high advisory, else the moderate ones of one dependency.
- Leave `fix` out when there is none.
- An audit that fails does not stop the run: the `scope` step warns, and the report says what was not audited.

<details>
<summary>What it looks at</summary>

- The files changed and the pull requests merged since the last maintenance feature whose tickets step passed started, or in the last 7 days on a first run. The audit always covers every production dependency.
- The `scope` step cuts the app files, then the tests, into batches of at most 50,000 lines, and writes a ticket per batch. The tickets run in parallel, and one with nothing to fix opens no pull request. The files of a ticket whose session did not finish come back in the next run.
- A feature whose record, or the handoff of its `scope` step, does not parse does not count: the output of the `scope` step names it, since the step may then look further back.
- A command collects all of it, and leaves out the comments on a file that is gone. The sessions judge which comments still hold and which improvements are worth making.
- A file belongs to one ticket only: a vulnerability or a review comment takes it from the hygiene tickets, so the pull requests do not conflict.
- No step of it writes in `.factory/` or in the folders `bernard sync` renders.

</details>

<details>
<summary>When a run stalls, or you run it twice a day</summary>

- A stalled run fails the job and keeps its feature branch. Carry on from your machine with `bernard resume` and the feature `bernard run` printed, such as `bernard resume maintenance-2026-11-17`.
- A run that delivered deletes its feature branch, which holds only the tickets: the records stay on `bernard/records`.
- A second `bernard run --pipeline maintenance` the same day gets the next free name, `maintenance-2026-11-17-2`, then `-3`, and leaves the records of the first as they are. A name is taken when it has a record, records of its tickets, or a run that holds it.
- The workflow names its feature `maintenance-<date>` itself, to delete its branch once it delivered: started twice the same day, the second job is refused, since that feature has a record.
- A name you give, such as `bernard run nightly --pipeline maintenance`, is used as is. `--fresh` needs it: with no name, there is nothing to restart.

</details>

<details>
<summary>On GitLab or Azure DevOps</summary>

The pipeline runs the same there. `bernard init` writes no schedule for them: start the command above from a scheduled job of your own.

</details>
