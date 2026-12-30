# Forge

The forge is where the pull requests open and your checks run: GitHub, GitLab or Azure DevOps. `bernard init --forge` sets it for you.

**I want to…**

- [set my forge](#set-your-forge)
- [land tickets when my CI ignores pushed branches](#land-without-waiting-for-the-checks)
- [understand why a command is blocked or failed](#read-an-exit-code)

## Set your forge

In `.factory/factory.config.ts`:

```ts
adapters: {
  forge: { type: 'github' },
},
```

Then sign in with the forge's tool, where the steps run:

| `type` | Sign in | What Bernard opens |
|---|---|---|
| `github` | `gh auth login`, or `GH_TOKEN` | A pull request. |
| `gitlab` | `glab auth login` | A merge request. On your own instance, add its `host`: `host: 'gitlab.example.com'`. |
| `azure-devops` | `az login`, with the `azure-devops` extension | A pull request. |

**Check it worked:** the tool's own status command, such as `gh auth status`, names your account.

To change forge later, do the same two steps. There is nothing to sync: the commands read the config on each run. Your tracker does not change the forge: with Jira and Azure DevOps, take `azure-devops`.

<details>
<summary>Signed in as a GitHub App</summary>

`gh` can also be signed in with a GitHub App's token, such as in a scheduled job. Bernard then opens the pull requests as the App's bot and assigns them to nobody, since GitHub refuses an App as an assignee.

An App's token expires after an hour. For a longer run, sign `gh` in rather than setting `GH_TOKEN`, and renew that login while the run goes on: `gh` reads it at each call.

</details>

<details>
<summary>Which checks count on each forge</summary>

- **GitHub:** the checks of the pull request's last commit. A failed check's log comes from `gh run view --log-failed`.
- **GitLab:** the jobs of the merge request's head pipeline. A job allowed to fail passes; a manual job that blocks the pipeline waits for a person. `host`, `gitlab.com` by default, is given to `glab` as `GITLAB_HOST`.
- **Azure DevOps:** the pull request's build and status policies; the other policies are the team's review. `az` serves no log: a failed check gives its build's link.

</details>

## Land without waiting for the checks

`bernard merge` waits for the checks your CI runs on a pushed branch before it lands it. If your CI runs on pull requests only, or you have none, turn that off:

```ts
adapters: {
  forge: { type: 'github', waitForPushChecks: false },
},
```

| `waitForPushChecks` | `bernard merge` |
|---|---|
| `true` (default) | Lands once the pushed commit's checks are green. It is blocked when none registers. |
| `false` | Lands without reading the CI at all. |

`bernard ready-for-review` waits for its pull request's checks either way.

<details>
<summary>When the target moves while the branch lands</summary>

With `true`, `bernard merge` merges the target again and waits for the checks of that new commit before it tries again, five rounds at most.

</details>

## What the two commands do

The core's two ending segments run one command each (ADR-0036):

| Command | What it does |
|---|---|
| `bernard merge` | Merges the target branch into the ticket's or the feature's, pushes it, waits for the checks, and lands it. |
| `bernard ready-for-review` | Merges the target branch into the ticket's or the feature's, pushes it, opens or updates the pull request, waits for the checks, and takes it out of draft. |

The git half is the same on every forge. The forge's half goes through its own command-line tool, signed in as the developer ([IDR](../idr/branches-and-pull-requests.md#the-forge)).

### Read an exit code

| Exit | Meaning |
|---|---|
| `0` | Green. |
| `1` | Failed, with a class: `conflict`, `uncommitted` or `ci-red`, which comes with the failed checks. |
| `2` | Wrong usage. |
| `75` | Blocked: no check registers, none concludes, or one waits on an approval. |

<details>
<summary>When the checks count as green</summary>

- The command keeps no state: it reads the forge again on each run.
- It gives every check 90 seconds to register. Then two reads, a poll apart, must give the same set, with every check passed, within 9 minutes. Anything else is not green.

</details>

<details>
<summary>What happens on a conflict or a red check</summary>

- `bernard ready-for-review` merges a pull request that conflicts with its base with it, once per run, and pushes it. One that still conflicts fails with the class `conflict`, and the step goes back to `describe`.
- `--failed-log <link>` prints the log of a failed check, which `ci-fix` reads.
- The exit codes and the `result.json` are those of a [command step](steps.md#run-a-command).

</details>

<details>
<summary>When the pull request is already open as a draft</summary>

- `bernard ready-for-review` takes it out of draft once its checks are green and nothing conflicts. A run that fails or is blocked leaves it a draft.
- On GitLab, this removes the draft prefix of the merge request's title.
- A CI that skips drafts blocks the command: no check registers, or none concludes. Azure DevOps runs no build policy on a draft by itself. Queue the build, or publish the pull request yourself, then run the step again.
- A GitHub job skipped on a draft counts as passed. When the change out of draft starts that job, the command does not wait for it.

</details>

<details>
<summary>Which <code>bernard</code> the sessions run</summary>

The one your project installs in `.factory/`: the local runner and the reference Coder template put `.factory/node_modules/.bin` on their PATH.

</details>
