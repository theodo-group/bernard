# Coder

With the `coder` runner, each ticket gets its own [Coder](https://coder.com/) workspace: a machine with the repository, the tools and a database, apart from yours.

**I want to…**

- [run in Coder workspaces](#run-in-coder-workspaces)
- [try Coder on my machine](#run-a-local-coder)
- [add a system package to the workspaces](#add-a-system-package-to-the-workspaces)
- [write my own template](#write-your-own-template)

## Run in Coder workspaces

In `.factory/factory.config.ts`:

```ts
adapters: {
  runner: { type: 'coder', template: 'my-project', repo: 'my-project' },
},
```

**Check it worked:** `bernard run my-feature` checks your Coder setup first. At a terminal, it offers to fix what is missing.

| Field | Default | Meaning |
|---|---|---|
| `template` | required | The Coder template of the workspaces. `bernard run` can [create it for you](#what-bernard-checks-before-a-run). |
| `repo` | required | The repository the workspaces clone, as the template names it. |
| `dockerfile` | the reference template's | The Dockerfile of the workspaces' image, from the project's root: [below](#add-a-system-package-to-the-workspaces). |
| `local` | `false` | Runs the workspaces on a Coder in Docker, on this machine: [below](#run-a-local-coder). |
| `supervisor` | `'none'` | What keeps each step running: [Runner](runner.md#keep-a-step-alive-when-the-run-stops). |
| `maxWorkspaces` | `6` | The most workspaces of the template you run at once, at least 2: [ADR-0083](../adr/0083-how-many-workspaces-run-at-once-and-where-the-rest-queue.md). |

For a run hosted in a Coder workspace, `bernard status` reads no queue: its trace is not readable locally, so a ticket queued for a workspace slot shows as in progress there ([ADR-0083](../adr/0083-how-many-workspaces-run-at-once-and-where-the-rest-queue.md)).

## What Bernard checks before a run

`bernard run` and `bernard resume` check the Coder setup before anything else:

| Problem | At a terminal |
|---|---|
| Not logged in | They offer to start a local Coder, else start `coder login`. |
| Template missing | They offer to create it from the reference template. |
| Template lacks parameters | They name them, and offer to replace it with the reference template. |

**In CI**, set `CODER_URL` and `CODER_SESSION_TOKEN` to log in, and pass `--yes` to create or replace the template. Without a terminal, they never prompt: they refuse, and print the command to run or the variable to set.

<details>
<summary>How the template is pushed and versioned</summary>

- With `CODER_URL` and `CODER_SESSION_TOKEN` set, they log in with them, at a terminal too.
- A push passes `GH_TOKEN` (or `GITHUB_TOKEN`) as `github_token`, and names its version after the folder's hash: `coder templates push <template> --directory <scratch>/coder/template --name <hash>`.
- A replaced template keeps its previous version in its history: `coder templates versions promote` brings it back.
- When another version is active on a [local Coder](#run-a-local-coder), they promote or push the folder's, and update the outdated workspaces before their next step.
- When another version is active on a shared Coder, they push nothing: they warn, print the `coder templates push` command, and the run goes on with the active version.

</details>

<details>
<summary>When a workspace is created, stopped and deleted</summary>

- `coder create` times out after 10 minutes: the run stops with an error naming the workspace.
- Its build output goes to the run's telemetry, as the attempt `<workspace>/create` (`attempts/<workspace>/create.log` in the run's folder, with the default telemetry).
- A ticket that waits on a human has its workspace stopped once its record is committed: at a gate that blocks, on its decisions or for a retry. It frees its CPU and memory, and keeps its disk, its branch and its database. The ticket's next step or record line starts it again.
- A failed step the run tries again keeps its workspace running.
- A `DONE` ticket's workspace is deleted. The feature's own is deleted [at the end of the run](runner.md#where-a-run-goes-on) that delivers it.
- A run that ends undone, `stalled`, `failed` or interrupted by Ctrl+C or `SIGTERM`, stops every workspace it holds, the feature's `<feature>-plan` included, and deletes none ([ADR-0082](../adr/0082-what-a-run-that-ends-undone-leaves-running.md)). It stops them once `run.end` is written and the trace archived, and the feature's own 30 min after the run has exited. A workspace where a step of `supervisor: 'tmux'` still runs stays running: a resumed run follows that step.
- `bernard resume`, and an answer given in the viewer, go on at once in the feature's workspace during these 30 min. Later, they start it again: the answer waits for the restart, 22 to 114 s measured on a local Coder. A stopped ticket workspace starts again at the ticket's next step. The run goes on from its records.
- A run killed with `SIGKILL`, or one that fails before its runner is built, stops nothing: `coder stop <workspace> --yes` does it by hand.

</details>

## Write your own template

The [reference template](../../core/coder/template/main.tf) works as it is, on Docker. To write your own, define the four parameters the runner passes to `coder create --template <template>`:

| Parameter | The workspace |
|---|---|
| `repo` | Has the repository cloned at `~/work`. |
| `branch` | Has `~/work` on this branch. |
| `base` | Creates `branch` from this branch when the remote has none: the pipeline's `baseBranch` for a step of the feature, and for a ticket's the [branch it starts from](pipeline.md#the-pull-request-mode). |
| `with_db` | Has a database of its own when `true`: ticket workspaces get one, the feature's does not. |

The workspace also has, before the runner connects:

- its startup scripts done;
- Node, pnpm, the `claude` CLI and, for the pull requests, the `gh` CLI;
- the `coder` CLI, signed in by `CODER_URL` and `CODER_SESSION_TOKEN`: the orchestrator creates the tickets' workspaces from the feature's;
- `tmux`, for the [run session](runner.md#where-a-run-goes-on), and for the steps with `supervisor: 'tmux'`;
- whatever else your checks need.

<details>
<summary>What the reference template sets up</summary>

- It runs a container of the image its folder's two Dockerfiles build, a clone from GitHub, and a Postgres at `DATABASE_URL` with a password generated per workspace.
- Its `github_token` variable is the token the workspaces clone and push with: git reads it from `GH_TOKEN` through a credential helper at each call, so it never lands on disk.
- Claude Code, `gh` and `jq` are in the image, at pinned versions, from npm and from checksum-verified releases: its [`tools.Dockerfile`](../../core/coder/template/tools.Dockerfile) adds them on top of the Dockerfile's image. Bump them there.
- At a workspace's first start, only the `coder` CLI, from the Coder itself at the server's version, the repository, pnpm and the project's packages download.
- Its `.terraform.lock.hcl` pins the Terraform providers. The Coder server runs Terraform, not the workspace: with the lock file it downloads each provider once, and only asks the registry about it at the next builds. Without it, it downloads them at every build. After a change of a provider, run `terraform providers lock -platform=linux_amd64 -platform=linux_arm64` in the folder.
- `CODER_URL` is the Coder's access URL and `CODER_SESSION_TOKEN` the session token Coder gives the workspace's owner: every process in the workspace, the steps' agents among them, can act on Coder as that owner.

</details>

## Add a system package to the workspaces

A step runs as `node`, without root: it cannot install a system package. Name your own Dockerfile to add them, such as the browser of an end-to-end test:

```ts
adapters: {
  runner: { type: 'coder', template: 'my-project', repo: 'my-org/my-project', dockerfile: '.factory/coder/Dockerfile' },
},
```

Start from the reference [Dockerfile](../../core/coder/template/Dockerfile), `node:24-trixie` with `tmux`, then:

- **Copy nothing:** your Dockerfile's build context holds only the template's files. Install from the network, at pinned versions.
- **Install outside `/home/node`:** that volume outlives the image and hides what the image puts there. Put a browser under `/opt`, with `PLAYWRIGHT_BROWSERS_PATH`.
- **Leave out Claude Code, `gh` and `jq`:** the template adds them on top of your image.
- **Set variables with `ENV`:** they reach the steps, except `PATH`, which the template replaces.

<details>
<summary>How the image reaches Coder</summary>

- Bernard writes the reference template's files, with your Dockerfile in place of its own, to `<scratch>/coder/template/`, the folder it pushes as the template.
- The folder's version is a hash of its files, the name it is pushed under. The [setup check](#what-bernard-checks-before-a-run) compares it with the template's active version.
- The contract stays the four parameters above: the Dockerfile changes the image, never the template's logic.
- The Coder agent runs in the container, and its sessions inherit its environment: that is how `ENV` reaches the steps.

</details>

<details>
<summary>An example: this repo's Dockerfile</summary>

- This repo's [Dockerfile](../../.factory/coder/Dockerfile) adds the Chromium of its Playwright and the `mongod` of its `mongodb-memory-server`. `pnpm check image-pins` fails when a version differs from `pnpm-lock.yaml`'s.
- It sets `MONGOMS_DISTRO=ubuntu-22.04`: MongoDB publishes no arm64 build for Debian, so the image takes the Ubuntu one. `MONGOMS_DOWNLOAD_DIR=/opt/mongodb` is where the integration tests find it.

</details>

## Run a local Coder

Set `local: true` on the runner, and `bernard run` starts a Coder in Docker for you, at http://localhost:7080:

```ts
adapters: {
  runner: { type: 'coder', template: 'my-project', repo: 'my-project', local: true },
},
```

| To | Run |
|---|---|
| Start it without a run | `bernard coder up`, or `bernard view` |
| Stop it | `docker stop bernard-coder` |
| Remove it, with its workspaces' history | `docker rm bernard-coder && docker volume rm bernard-coder` |

> [!WARNING]
> The container has root on your machine, through the Docker socket Coder needs to create the workspaces, and so does its admin. It is for a single developer on their own machine: do not share it.

<details>
<summary>What Bernard sets up</summary>

- The `bernard-coder` container, from `ghcr.io/coder/coder`, published on 127.0.0.1 only, unless it already answers. The Docker socket is mounted, so it creates the workspaces as sibling containers.
- The `bernard` Docker network, created if missing. The workspaces join it through the template's `coder_network` variable, pushed as `coder_network=bernard`, and reach the Coder at http://bernard-coder:7080, its access URL.
- Its admin, `admin@bernard.local`, on its first start, with a password kept in `~/.config/bernard/local-coder-password`.
- The Coder CLI, signed in to it in place of any other Coder it was signed in to.
- `CODER_DISABLE_DIRECT_CONNECTIONS=true`, to reach the workspaces through the Coder's relay: a direct connection from macOS into the containers can stall `coder ssh` for tens of seconds.

</details>

<details>
<summary>How it stays up and up to date</summary>

- The container and its volume stay up after the run, for the next one. Docker restarts the container when the Coder exits, as it does when it wakes from a sleep that froze Docker's VM.
- Bernard owns that Coder, so it keeps it on the version your template folder makes, without asking. When another version is active, it promotes the version of the folder's hash if the template has one, else pushes the folder, and says which.
- Before a step runs in a workspace that `coder list` marks outdated, it runs `coder update` on it, which rebuilds its container from the new image and keeps its home.
- It never does so before reading a record or rejoining a step: a step of a stopped run may still work there under `tmux`.

</details>
