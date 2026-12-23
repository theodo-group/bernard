# Tracker

With a tracker, a feature starts from an issue, and the issue moves as the run goes on. Bernard works with Jira Cloud, GitHub issues and Asana.

**I want to…**

- [start a feature from a Jira issue](#start-a-feature-from-a-jira-issue)
- [start a feature from a GitHub issue](#start-a-feature-from-a-github-issue)
- [start a feature from an Asana task](#start-a-feature-from-an-asana-task)
- [pick the issue from a list in the viewer](#pick-the-issue-in-the-viewer)
- [set the tracker's variables once, for `bernard run` and `bernard view`](#set-the-variables-once)
- [have Bernard create the tickets' issues](#let-bernard-create-the-tickets-issues)
- [link issues my team created](#link-the-issues-your-team-created)

## Start a feature from a Jira issue

1. Map the run's events to your Jira statuses, in `.factory/factory.config.ts`:

   ```ts
   adapters: {
     tracker: {
       type: 'jira',
       statuses: { started: 'In Progress', inReview: 'In Review', blocked: 'Blocked', done: 'Done' },
     },
   },
   ```

2. Give your site and an [API token](https://id.atlassian.com/manage-profile/security/api-tokens), then start from the issue:

   ```sh
   export JIRA_BASE_URL=https://acme.atlassian.net JIRA_EMAIL=dev@acme.com JIRA_API_TOKEN=… JIRA_PROJECT=DATA
   bernard run DATA-12             # the feature data-12, on feat/data-12-<slug>
   ```

   The viewer reads them from the terminal that starts it: [set them once](#set-the-variables-once), then restart `bernard view`.

**Check it worked:** `bernard status data-12` shows the feature, and the issue moves to your `started` status.

| Variable | Meaning |
|---|---|
| `JIRA_BASE_URL` | The site, such as `https://acme.atlassian.net`. |
| `JIRA_EMAIL` | The account the API token belongs to. |
| `JIRA_API_TOKEN` | A token of that account, which reads the project's issues and moves them. |
| `JIRA_PROJECT` | The key of the project the issues are in, such as `DATA`. |

| Field | Default | Meaning |
|---|---|---|
| `statuses` | required | The status each [event](#when-an-issue-moves) moves an issue to, named exactly as the REST API names it. |
| `create` | none | Has Bernard create the tickets' issues: [below](#let-bernard-create-the-tickets-issues). |

<details>
<summary>What a Jira feature takes, and what is refused</summary>

- `bernard run` refuses a status that no transition of the project's workflow leads to.
- The issue's attachments, comments and subtasks are left out of the feature input.
- `bernard resume DATA-12` takes the key as well; `bernard status` takes the feature's id, `data-12`, since it opens no tracker.
- A feature starts only from an issue of `JIRA_PROJECT`, and from none that another feature tracks.

</details>

## Start a feature from a GitHub issue

1. Map the run's events to the fields of your project board, in `.factory/factory.config.ts`:

   ```ts
   adapters: {
     tracker: {
       type: 'github',
       statuses: {
         started: { Status: 'Dev team', 'Team progress': 'In progress' },
         inReview: { Status: 'Dev team', 'Team progress': 'In review' },
         blocked: { Status: 'Todo', 'Team progress': 'Not started' },
         done: { Status: 'Done', 'Team progress': 'Done' },
       },
     },
   },
   ```

2. Name your repository and your board, then start from the issue:

   ```sh
   export GITHUB_TRACKER_REPO=acme/app GITHUB_TRACKER_PROJECT=acme/7 GH_TOKEN=…
   bernard run 331                 # the feature issue-331, on feat/issue-331-<slug>
   ```

   The viewer reads them from the terminal that starts it: [set them once](#set-the-variables-once), then restart `bernard view`.

**Check it worked:** `bernard status issue-331` shows the feature, and the issue moves on your board.

| Variable | Meaning |
|---|---|
| `GITHUB_TRACKER_REPO` | The repository the issues are in, `owner/repo`. |
| `GITHUB_TRACKER_PROJECT` | The Projects (v2) board, `owner/number`: the owner is an organization or a user. |
| `GH_TOKEN` | A token with the `repo` and `project` scopes. Without it, the token of `gh auth login` is used. |
| `GITHUB_API_URL` | Optional: the API of a GitHub Enterprise server, such as `https://github.acme.com/api/v3`. Default: `https://api.github.com`. |

| Field | Default | Meaning |
|---|---|---|
| `statuses` | required | The option each board field takes on each [event](#when-an-issue-moves), named exactly as the board names them. |
| `create` | none | Has Bernard create the tickets' issues: [below](#let-bernard-create-the-tickets-issues). |

<details>
<summary>What a GitHub feature takes, and what is refused</summary>

- `bernard run` refuses a field that the board lacks or that is not a single select, and an option that the field lacks, and names each.
- The feature input is the issue's title and its body: its comments and sub-issues are left out.
- `bernard run 331` and `bernard run '#331'` both start the feature `issue-331` and record the key `#331`.
- `bernard resume 331` takes the key as well; `bernard status` takes the feature's id, `issue-331`.
- A feature starts only from an issue of `GITHUB_TRACKER_REPO`, and from none that another feature tracks. The number of a pull request is refused: it is not an issue.
- An issue that is not on the board joins it on its first move. An event sets its fields in the order of the map, and does not rewrite a field already at its option.

</details>

## Start a feature from an Asana task

1. Map the run's events to what they set on a task of your project, in `.factory/factory.config.ts`:

   ```ts
   adapters: {
     tracker: {
       type: 'asana',
       statuses: {
         started: { section: 'In progress', fields: { Stage: 'Dev' }, completed: false },
         inReview: { section: 'Review', fields: { Stage: 'Waiting for PO' } },
         blocked: { fields: { Stage: 'Blocked' } },
         done: { section: 'Done', completed: true },
       },
     },
   },
   ```

2. Name your project and give a [personal access token](https://developers.asana.com/docs/personal-access-token), then start from the task, by its gid or its URL:

   ```sh
   export ASANA_PROJECT=1200000000000001 ASANA_TOKEN=…
   bernard run 1201234567890123    # the feature task-1201234567890123, on feat/task-1201234567890123-<slug>
   ```

   The viewer reads them from the terminal that starts it: [set them once](#set-the-variables-once), then restart `bernard view`.

**Check it worked:** `bernard status task-1201234567890123` shows the feature, and the task moves to your `started` section.

| Variable | Meaning |
|---|---|
| `ASANA_TOKEN` | A personal access token that reads the project's tasks and moves them. |
| `ASANA_PROJECT` | The gid of the project the tasks are in, such as `1200000000000001`. |
| `ASANA_API_URL` | Optional: the API to call. Default: `https://app.asana.com/api/1.0`. |

| Field | Default | Meaning |
|---|---|---|
| `statuses` | required | What each [event](#when-an-issue-moves) sets on a task, named exactly as the project names them: below. |
| `create` | none | Has Bernard create the tickets' tasks: [below](#let-bernard-create-the-tickets-issues). |

An event sets any of:

- `section`: the section of `ASANA_PROJECT` the task moves to;
- `fields`: the option each single-select custom field takes;
- `completed`: whether the task is completed, `false` reopening it.

An event that sets none of the three is refused.

<details>
<summary>What an Asana feature takes, and what is refused</summary>

- `bernard run` refuses a section the project lacks, a field not on the project or not a single select, and an option the field lacks, and names each.
- The key of a task is its gid. The task's URL, `https://app.asana.com/0/<project>/<task>` or `https://app.asana.com/1/<workspace>/project/<project>/task/<task>`, gives the same key, from `bernard run` as from a `trackerKey`.
- The feature input is the task's name and its notes, converted to Markdown: its comments, attachments and subtasks are left out.
- `bernard resume 1201234567890123` takes the key as well; `bernard status` takes the feature's id, `task-1201234567890123`.
- A feature starts only from a task of `ASANA_PROJECT`, and from none that another feature tracks.
- An event moves the task to its section of `ASANA_PROJECT`, then sets its fields and its completion. A task not in the project joins it on its first move; its sections in other projects are left as they are.

</details>

## Pick the issue in the viewer

With a tracker, the *Feature* field of *Nouveau run* in `bernard view` lists the project's open issues, through the tracker's `open()`. Type to search, pick one, then *Lancer*: the run starts from its key, as `bernard run <key>` does.

| Tracker | Listed, in this order | Status shown | The token must read |
|---|---|---|---|
| Jira | The issues of `JIRA_PROJECT` not in the _Done_ category, last updated first | The issue's status | The issues: _Browse Projects_ on `JIRA_PROJECT`, `read:jira-work` for a scoped token |
| GitHub | The open issues of `GITHUB_TRACKER_REPO`, last updated first, no pull request | The board fields `statuses` names, joined: `Dev team · In progress` | The issues and the board: `repo` and `read:project`, which `project` includes |
| Asana | The tasks of `ASANA_PROJECT` not completed, in the project's order | The task's section in `ASANA_PROJECT` | The project's tasks and their sections |

<details>
<summary>What the list leaves out, and when it is read</summary>

- An issue another feature tracks, as its own or as a ticket's, is left out. A record that cannot be read is skipped, with a warning in `bernard view`'s terminal.
- At most 500 issues are read: when more are open, the field says the list is partial, and the key of an issue left out can still be typed.
- A GitHub issue off the board, or a GitHub tracker whose `statuses` name no field, shows no status.
- The list is read as the home page opens, and again as the field opens or takes the focus over a minute later. It is never polled.
- A tracker that cannot be read, a variable missing or a token refused, leaves a plain field that says the list is unavailable; the terminal says why. A typed slug or key launches as before.
- The list checks no status: `bernard run` still does, as the launch starts.

</details>

## Set the variables once

Bernard reads the variables from the environment it starts in, and loads no `.env` by itself. With [direnv](https://direnv.net), your shell sets them each time you enter the project:

1. Commit an `.envrc` with the values your team shares, and add `.env` to your `.gitignore`:

   ```sh
   export GITHUB_TRACKER_REPO=acme/app GITHUB_TRACKER_PROJECT=acme/7
   dotenv_if_exists .env
   ```

2. Put your own values and secrets in `.env`, such as `JIRA_API_TOKEN=…`.
3. Run `direnv allow`, then start `bernard view` again if it was running: it keeps the environment it started with.

**Check it worked:** `direnv status` shows the `.envrc` as loaded, and a launch from the viewer is no longer refused.

## Set the variables on Coder

On Coder, the run goes on in the feature's workspace. Set the tracker's variables in its template, or forward them from your terminal ([Where a run goes on](runner.md#where-a-run-goes-on)):

```sh
bernard run DATA-12 --forward JIRA_API_TOKEN   # and so on for each variable
```

They never go in the overlay. `bernard run` and `bernard resume` refuse to start without a required one, and name it.

## When an issue moves

The issue of the feature, and of each ticket that has one, moves on four events:

| Event | When |
|---|---|
| `started` | A step runs. |
| `inReview` | A gate waits. |
| `blocked` | A step's decisions or a retry wait for a human. |
| `done` | The ticket is `DONE`, or the feature is: its tickets are delivered, and its `downstream` has ended. |

An event you leave out moves nothing, and so does a GitHub one with no field.

<details>
<summary>When a move fails, or a run resumes</summary>

- A move that fails, such as one the workflow forbids from the issue's current status, is a warning in the run's trace and log: the run goes on, and the issue moves again at its next event.
- A resumed run moves each issue once, straight to where the records leave it.

</details>

## Let Bernard create the tickets' issues

Add `create` to the tracker. Once the `tickets` step passes, Bernard creates an issue for each ticket that has none:

```ts
create: { issueType: 'Task' },
```

| Field | Default | Meaning |
|---|---|---|
| `issueType` | required | The type of each issue, as your project or organization names it. |
| `linkType` | `Blocks` | Jira only: the link between a ticket and the ones it depends on. GitHub always uses _blocked by_. |

Asana takes neither field: `create: {}`, with optional `tags`, the gids of the tags each task gets, and `assignee`, the gid or the email of the user it is assigned to. A dependency is always a _blocked by_ dependency of the task.

Each issue takes the ticket's title and the content of its file. It is a child of the feature's issue (a sub-issue on GitHub, a subtask on Asana) when the run started from one.

<details>
<summary>What is created, and in which order</summary>

- The issues are created before any ticket starts, one at a time, in the order of the tickets.
- The description is the ticket's file, converted to Jira's format, as it is on GitHub, or converted to the rich text Asana keeps (bold, italics, code, links, lists, quotes and two levels of headings; a table or an image becomes text). It is empty when the file is not found. With no feature issue, the issue has no parent.
- Each dependency then becomes a link: the ticket depended on blocks the one that depends on it. A pair whose two keys the plan gave is not linked.
- On GitHub, a created issue is not on the board until its first move, when its ticket starts. On Asana, a created task is in `ASANA_PROJECT` but in no section until then.
- Each created key is written to the feature's record as a `tracked` line, as soon as its issue exists. A resumed run, or a replay, reads these keys and creates nothing again.
- The keys then work as a plan's: the ticket's request, the status moves and the pull request titles use them, and another feature cannot start from them.

</details>

<details>
<summary>When a creation fails</summary>

- The type is not checked at startup: one the project refuses fails each create.
- A create or a link that fails is reported in the run's trace and log, and the run goes on. The ticket has no issue and none of its links, and nothing creates it again in this run.
- A crash between an issue's creation and its `tracked` line, or between the creates and their links, leaves a duplicate issue or a missing link: the tracker port has no search to find them.

</details>

## Link the issues your team created

Without `create`, Bernard creates no issue. Create the tickets' issues yourself, and have your `tickets` step return each one's key as the ticket's `trackerKey`: `DATA-13` in Jira, `331` or `#331` in GitHub, a gid in Asana.

Once the step passes, `bernard run` checks each key. It fails the step, with the class `unknown-tracker-key`, on:

- a key the project does not hold;
- a key two tickets share;
- the feature's own key, or one another feature tracks.

## What the steps get from the issue

- The issue's summary and description, converted to Markdown, are the feature input: kept in the `start` line of the feature's record, and given to the feature's own steps.
- The `prepare` prompt, in a `describe` step, puts the ticket's key in the pull request's title, as its Conventional Commits scope: `feat(DATA-12): …`.
