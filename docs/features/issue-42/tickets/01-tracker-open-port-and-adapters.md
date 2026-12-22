# Port `open()` and its three adapters

Goal: the `Tracker` port reads the open issues of the project, and the GitHub, Jira and Asana adapters implement it.

Depends on: none

## Scope
- `packages/contracts/src/tracker.ts`: `OpenIssue { key; title; status? }`, `OpenIssues { issues; partial }`, `Tracker.open()` with JSDoc, `OPEN_ISSUES_CAP = 500`.
- `packages/cli/src/adapters/{github,jira,asana}/tracker.ts` and their tests.
- Every `Tracker` fake in the tests of `packages/**` (they gain `open`) so typecheck passes.

## Acceptance criteria
1. GitHub: GraphQL `issues(states: OPEN)` ordered by last update, paginated by 100 up to the cap; pull requests and closed issues are absent (test with a fake `fetch`).
2. GitHub: status is the board fields named by `statuses`, deduplicated, joined with ` · `, from the item of the configured board only; none when the issue is not on the board or `statuses` is empty.
3. Jira: `POST /search/jql` with `project = "<KEY>" AND statusCategory != Done ORDER BY updated DESC`, following `nextPageToken`; status is the Jira status name.
4. Asana: `GET /projects/<gid>/tasks?completed_since=now`, following `next_page.offset`, project order kept; status is the section of the `ASANA_PROJECT` membership, none without one.
5. Each adapter stops at 500 issues and sets `partial` true only when more exist; under the cap `partial` is false.
6. `open()` never calls `checkStatuses()` and the port names no tool's status (ADR-0069).
7. Existing `move`, `create`, `checkStatuses` behaviours and their tests keep passing.

## Leaves out
The viewer, the CLI action, the stubs, docs.
