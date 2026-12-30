# Records

A record is the log of what a run did for a feature or a ticket: it is what `bernard resume` goes on from. By default, records go on a branch of your remote, and you have nothing to set.

**I want to…**

- [keep the records on a branch](#keep-the-records-on-a-branch), the default
- [keep the records in MongoDB](#keep-the-records-in-mongodb)
- [resume a feature, or start it again](#resume-a-feature-or-start-it-again)
- [upgrade with records of an older version](#upgrade-with-records-of-an-older-version)

## Keep the records on a branch

No code branch, pull request or merge ever touches it. To change its name, in `.factory/factory.config.ts`:

```ts
adapters: {
  records: { type: 'branch', branch: 'bernard/records' },
},
```

**Check it worked:** after a run's first step, the branch is on your remote: `git ls-remote origin bernard/records`.

| Field | Default | Meaning |
|---|---|---|
| `branch` | `bernard/records` | The branch that holds the records, created with the first one. |

<details>
<summary>Which branch names are refused</summary>

- A pipeline's base branch, the leading folder of a `branches` template (`feat` and `ticket` by default) and any branch under one of them: they hold code, and git cannot keep `feat` beside `feat/<feature>`.
- A name git takes for no branch.

</details>

<details>
<summary>How the records are committed and pushed</summary>

- The branch is never checked out in a ticket's or the feature's working copy. `bernard run` commits to a clone of the project's remote of its own for each feature, under `records/` in `paths.scratch`, and pushes from there.
- A push that finds the branch moved fetches, rebases and pushes again, five times at most. Any other refusal fails with git's message, and the run's end reports that a record was committed but not pushed.
- A delivered run on Coder keeps the feature's workspace then, when it is driven from it: its clone holds the only copy of those records.
- A project with no remote `origin` keeps the records in those clones: a resume, `bernard status` and the viewer read them there.
- With a remote, a resume, `bernard status` and every other command that reads the records take the remote's copy, or this machine's when it extends the remote's: a clone left behind by a run another machine cleared never outvotes the remote, even for a record the remote no longer holds. A record whose push never landed is still read on its machine. A remote that cannot be reached is an error, never an absent record.

</details>

## Keep the records in MongoDB

No branch and no clone:

```ts
adapters: {
  records: { type: 'mongodb', database: 'bernard' },
},
```

```sh
export BERNARD_RECORDS_MONGODB_URI=…   # the connection string: a secret, never in the overlay
```

**Check it worked:** a run that cannot use the database stops at its start, and says why.

| Field | Default | Meaning |
|---|---|---|
| `database` | required | The database that holds the two collections. Their names are fixed. |

- **The server** must be a replica set, which every Atlas cluster is, or a sharded cluster. A self-hosted `mongod` starts with `--replSet` and `rs.initiate()`.
- **There is no offline resume:** a resume needs the connection. With `branch`, only a project with no remote `origin` resumes without one.

<details>
<summary>What the two collections hold</summary>

- `records` holds a document per line, `{ feature, ticket, seq, at, line }`, `ticket` being null for the feature's own.
- `record_files` holds a document per file of an attempt, `{ feature, ticket, step, attempt, path, content }`.
- A log reads in the order of `seq`, which the write gives each line from the database, never in the order of `at`, the clock of the machine that wrote it.
- A line and the files of its attempt are written in one transaction, which a standalone server does not have.

</details>

<details>
<summary>Connection and rights</summary>

- The connection string is redacted from the records, like the other secret variables. Its name is its own, so it never collides with the `MONGODB_URI` of the project's app.
- A run's first write creates the indexes. `bernard status`, `optimise` and the other commands that only read need no more than the `read` role.

</details>

## Resume a feature, or start it again

A feature that has a record is never started by accident: `bernard run` refuses it and names the way on.

```sh
bernard resume my-feature        # carries on from its records
bernard run my-feature --fresh   # clears its records and starts from the base branch
```

<details>
<summary>What a resume goes on with</summary>

- The pipeline its record holds, not today's config: the feature finishes on the graphs it started with.
- The prompts, the harness and the adapters of today's config.
- A step that ran when the run stopped is found again when the [supervisor](runner.md#keep-a-step-alive-when-the-run-stops) allows it. Otherwise it counts as a crash, and runs again while it has [crashes left](pipeline.md#declare-a-pipeline).

</details>

<details>
<summary>When a resume is refused</summary>

- The feature has no record, or the remote that holds it cannot be reached.
- The answer you send fits nothing the feature waits on.
- Another process drives it: the refusal names it, and `bernard attach` follows it. A gate's answer or a retry goes through all the same, to the process that drives it on this machine.
- The config no longer gives a recorded agent step the same params or subagents: put them back, or start again.
- The records do not replay, or an older Bernard wrote [a pipeline this one cannot run](#upgrade-with-records-of-an-older-version).

</details>

<details>
<summary>What <code>--fresh</code> clears</summary>

- Every record of the feature, those of its tickets included, even one its own record does not list.
- The working copy of each ticket, and its branch, reset to the base on the remote when it was pushed.
- The code of the feature's branch, which keeps its name: it is reset to the base, and force-pushed when it was pushed.
- For one ticket only, see [Start a ticket afresh](../recipes/operate.md#start-a-ticket-afresh).

</details>

## Upgrade with records of an older version

Finish the running features before you upgrade. `bernard resume` refuses a feature whose pipeline the new version cannot run: finish it on the version that started it, or start it again with `bernard run <feature> --fresh`.

The features already done need nothing: `bernard status`, `bernard optimise digest` and `bernard view` read their records as they are ([IDR](../idr/records-and-resume.md#who-reads)).

Records of v0.1.2 and earlier sit on your code branches, in `docs/features/<feature>/.pipeline/`. With the `branch` store, copy those of your base branch, here `main`, to the records branch, from your checkout:

```sh
git fetch origin
git worktree add --detach ../bernard-records origin/main
cd ../bernard-records
if git fetch origin bernard/records; then
  git switch --detach FETCH_HEAD
else
  git switch --orphan records-import
fi
git checkout origin/main -- ':(glob)docs/features/*/.pipeline/**'
if git rev-parse --verify HEAD; then git checkout HEAD -- .; fi
git commit -m 'chore: import the records of v0.1.2 and earlier'
git push origin HEAD:refs/heads/bernard/records
cd - && git worktree remove ../bernard-records
```

**Check it worked:** `bernard status` lists those features.

<details>
<summary>What the copy does, and does not do</summary>

- The records already on the branch win over the copied ones.
- Replace `docs/features` when you set `paths.features`, and `bernard/records` when you set `branch`.
- It leaves out the records of branches never merged, and does not write to MongoDB.

</details>

## What both stores share

- **The layout** under `paths.features`: `<feature>/.pipeline/feature/` for the feature's upstream steps, and `<feature>/.pipeline/<ticket>/` for a ticket. Each holds a `log.jsonl` and the handoffs of its attempts. `paths.features` is the only part you can change.
- **What stays out:** the logs of the sessions, kept with [the run's trace](telemetry.md), and the working files of a step, which go with its working copy.
- **A record that cannot be written stops the run**, as no resume could replay one with a missing line.
- **Secrets:** one in a line or a handoff becomes `[REDACTED:<name>]`. One in a file a session wrote, or in its name, refuses the write and stops the run: remove it, then resume.
- **What counts as a secret:** the secret variables Bernard reads, from 8 characters on, and the shapes of GitHub, AWS and Anthropic keys, private keys and JWTs. It does not know your project's own variables.
