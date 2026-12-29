# Records

A record is the log of what a run did for a feature or a ticket: it is what `bernard resume` goes on from. By default, records go on a branch of your remote, and you have nothing to set.

**I want to…**

- [keep the records on a branch](#keep-the-records-on-a-branch), the default
- [keep the records in MongoDB](#keep-the-records-in-mongodb)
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
- A project with no remote `origin` keeps the records in those clones, and a resume and `bernard status` read them there.
- With a remote, a resume, `bernard status` and every other command that reads the records take the remote's copy, or this machine's when it extends the remote's: a clone left behind by a run another machine cleared never outvotes the remote (ADR-0020).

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
- **There is no offline resume:** a resume needs the connection, where `branch` falls back on this machine's clone (ADR-0063).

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

## Upgrade with records of an older version

Finish the running features before you upgrade. `bernard resume` refuses a feature whose pipeline the new version cannot run: finish it on the version that started it, or start it again with `bernard run <feature> --fresh`.

The features already done need nothing: `bernard status`, `bernard optimise digest` and `bernard view` read their records as they are (ADR-0075).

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

- **The layout** under `paths.features`: `<feature>/.pipeline/feature/` for the feature's upstream steps, and `<feature>/.pipeline/<ticket>/` for a ticket. Each holds a `log.jsonl` and the handoffs of its attempts (ADR-0063).
- **Secrets:** one in a line is redacted. One in a file, or in a file's name, refuses the write and stops the run.
