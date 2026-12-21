# GitHub

Tickets are issues of `theodo-group/bernard`, tracked on the org project board `theodo-group` #10. Where a ticket stands lives in the board's fields, not in labels or the issue state.

The board is Theodo's internal board: an outside contributor neither sees it nor needs it, and works through issues and pull requests.

## Board

- `Status`: the team that owns the ticket. Columns in order: `Backlog`, `Refinement team`, `Dev team`, `Code quality team`, `Adoption`.
- `Team progress`: where the ticket is inside its column. `In progress`, then `Ready for next team`.

A new ticket is added to the board as `Backlog` / `In progress`, never with an empty field.

A ticket moves one step at a time: `In progress` → `Ready for next team` → next column's `In progress`. Never skip a step.

It reaches `Ready for next team` only when it meets the column's Quality Control Point. Each QCP is the description of its `Status` option:

```sh
gh api graphql -f query='{organization(login:"theodo-group"){projectV2(number:10){field(name:"Status"){... on ProjectV2SingleSelectField{options{name description}}}}}}'
```

One ticket `In progress` per person at a time.

### Moved by Bernard

`bernard run <n>` starts the feature `issue-<n>` from the ticket `#<n>`, and moves the ticket inside the `Dev team` column, the one it works in (`adapters.tracker` in [.factory/factory.config.ts](../.factory/factory.config.ts)):

| When | `Status` | `Team progress` |
|---|---|---|
| A step runs | `Dev team` | `In progress` |
| The run is done: the feature's pull request is ready for review | `Dev team` | `Ready for next team` |
| A gate waits, in a pipeline that has one | `Dev team` | `Ready for next team` |

Humans move it everywhere else, from the review of the pull request on. A run that waits on a question or a retry leaves the ticket `In progress`: the board has no blocked column.

The run's environment needs:

- `GITHUB_TRACKER_REPO=theodo-group/bernard` and `GITHUB_TRACKER_PROJECT=theodo-group/10`: set where you launch the run by [.envrc](../.envrc), through direnv, and in the Coder workspaces by [.factory/coder/Dockerfile](../.factory/coder/Dockerfile);
- `GH_TOKEN`, with the `repo` and `project` scopes.

[CONTRIBUTING.md](../CONTRIBUTING.md#run-the-factory-on-this-repo) has the commands.

### Question tickets

A ticket with the `question` label asks for a decision, not code. It is answered in `Refinement team`: its QCP is an ADR, committed on `main`, that settles the question. It then skips `Dev team`: `Code quality team` reviews the ADR and closes the ticket. The implementation goes into a new `Feature` ticket, linked to the question and the ADR, which starts in `Refinement team` / `Ready for next team`.

### Tooling tickets

A ticket with the `tooling` label improves how this repo is built, not what it ships: its own `.factory/` pipelines, its dev scripts, its CI, its GitHub setup. Once it is done, a project that upgrades `@theodo/bernard` sees no difference.

### Good for Bernard

The `good for bernard` label marks a ticket that can be launched today on an autonomous `bernard run`: Bernard does the work with no one in the session, and a human only acts at the pipeline's gates. A ticket gets it when all of these hold:

- It is refined: in `Refinement team` / `Ready for next team`, not yet launched.
- No open ticket blocks it.
- Its expected output is checked by the repo's automated checks: tests with fakes, `pnpm check`, the demo replay.

It does not get it when it needs, during the work:

- a decision: a `question` ticket never gets it;
- real infrastructure that the tests do not stand in for: a Coder workspace, Windows, a forge's settings;
- a check by hand or by eye: a viewer layout, a flaky or manual test.

Such a ticket is done in one Claude session that a human drives. The label is set when the ticket reaches `Refinement team` / `Ready for next team`, and removed when that stops being true.

## gh

- Board commands need the `project` scope: `gh auth refresh -s project`.
- `gh project item-list 10 --owner theodo-group --format json` gives each item's fields as keys (`status`, `team progress`).
- `gh project item-edit` takes ids, not names: the project id (`gh project view`), the item id (`item-list`), the field and option ids (`field-list`).
- `Priority` is an org issue field, not a project field: `gh project` shows no options for it. Read and write it through GraphQL with the `GraphQL-Features: issue_fields` header (`issueFieldValues`, `setIssueFieldValue`).
- `Type` is set on the issue: `gh issue edit <n> --type Feature`.

## Branches

A feature's tickets go through the feature branch, `feat/<feature>-<slug>` by default. How a ticket ends decides what happens to its ticket branch, `ticket/<feature>-<ticket>` by default ([ADR-0056](adr/0056-how-a-ticket-ends.md)): a graph that ends on `merge` lands it on the feature branch, with no pull request of its own, and deletes the branch once landed; a graph that ends on `ready-for-review` opens the ticket's pull request and keeps it until the team merges it. The feature's own pull request to `main` is opened by its downstream, which runs on the feature branch once every ticket is done and ends on `ready-for-review` by default ([ADR-0041](adr/0041-who-opens-the-features-pull-request.md)). A ticket that ends on `ready-for-review` is not known to be merged, so its dependents stack on its branch: how its merge is learned is left for later. A pipeline whose _pull request mode_ is `per-ticket` cuts the tickets from `main` instead, opens their pull requests to it, and keeps only the plan and the tickets on the feature branch ([ADR-0051](adr/0051-where-a-tickets-pull-request-goes.md)).

The overlay's `branches` sets both names, for a forge whose push rule refuses `ticket/` ([overlay](overlay.md#name-the-branches)).

The repo deletes a pull request's branch once it is merged (_Automatically delete head branches_). A closed pull request's branch is deleted by hand: `git push origin --delete <branch>`.

Four kinds of branch hold data, not work, and stay:

- `assets/pr-<n>`: the images that pull request `#<n>`'s description shows.
- `bernard/records`: the factory's records, its `.pipeline/` folders, written through the records port. No pull request targets it and nothing merges it ([ADR-0063](adr/0063-where-a-runs-records-are-stored.md)).
- `bernard/runs`: the archive of each run's trace, `<run>/run.json`, `events.jsonl`, `machines.json` and `snapshots/`, pushed by the branch telemetry adapter at the run's end, with the secrets redacted and no session log. No pull request targets it and nothing merges it ([ADR-0073](adr/0073-where-a-runs-trace-outlives-its-host.md)).
- `metrics`: the test durations of `main`'s CI runs, written by `.github/workflows/ci.yml`.
