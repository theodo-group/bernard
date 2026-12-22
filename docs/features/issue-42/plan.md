# Plan: list the tracker's issues in the viewer's *Nouveau run*

Issue #42. The *Feature* field of *Nouveau run* becomes a searchable list of the tracker's open issues when the project has a tracker; picking one fills the field with the key, and *Lancer* sends it as if typed.

## Approach

Add one read, `open()`, to the `Tracker` port; implement it in the three adapters; expose it to the viewer as an optional action and `GET /api/tracker-issues`; swap the card's `TextField` for HeroUI's `ComboBox` with custom values. The viewer never imports the CLI (ADR-0050); the port names no tool's status (ADR-0069), so `status` is a ready-to-display description, like `move`'s return. No new ADR (as the ticket says); an IDR is updated only if one covers the viewer's actions or the tracker port (`docs/idr/` is absent in this checkout, so nothing to edit).

## Changes

### Port: `packages/contracts/src/tracker.ts`
- `OpenIssue { key: string; title: string; status?: string }` and `OpenIssues { issues: OpenIssue[]; partial: boolean }`.
- `Tracker.open: () => Promise<OpenIssues>`, with a JSDoc: open issues of the project, at most 500, newest first (or the tool's own order), no pull requests.
- Export the cap `OPEN_ISSUES_CAP = 500` from the same file so adapters, the stubs' tests and the card share it. Every `Tracker` fake in tests gains `open`.

### Adapters (`packages/cli/src/adapters/*/tracker.ts`), each paginates to the cap and sets `partial` when more exist
- **GitHub**: GraphQL `repository(owner,name).issues(states: OPEN, first: 100, after, orderBy: {field: UPDATED_AT, direction: DESC})`, with `projectItems(first: 20)` -> `project { id }` and `fieldValues` single-select `name` + `field { name }`. Keep the item whose `project.id` is the board's (`loadedBoard()`, same call chain), and build the status from the fields `statuses` names (field names are the keys of every event's mapping, deduplicated, in config order), joined with ` · `, e.g. `Refinement team · Ready for next team`; none when no item or no such value. Issues only: the `issues` connection holds no pull requests. Stops after 5 pages of 100, `partial` = `hasNextPage` at the cap. `statuses` empty -> no status.
- **Jira**: `POST /rest/api/3/search/jql` with `{ jql: 'project = "<KEY>" AND statusCategory != Done ORDER BY updated DESC', fields: ['summary','status'], maxResults: 100, nextPageToken }`; loops on `nextPageToken` / `isLast`; status = `fields.status.name`.
- **Asana**: `GET /projects/<gid>/tasks?completed_since=now&opt_fields=name,memberships.project.gid,memberships.section.name&limit=100&offset=`, following `next_page.offset`; status = the name of the section of the membership whose project is `ASANA_PROJECT`; tasks keep the project's order. A subtask or a completed task is not returned by `completed_since=now`.
- Key formats are the adapters' own (`#12`, `EXP-1`, gid).

### CLI: `packages/cli/src/viewer/`
- Export `keysOfOtherFeatures` from `packages/cli/src/trackers/tracker.ts` (shared, not rewritten). It excludes one `feature`; the new call needs all records, so make its `feature` optional (`feature?: FeatureName`, the filter `other === feature` is then never true). Its `warn` skips an unreadable record with a warning, as today.
- New `packages/cli/src/viewer/tracker-issues.ts`: `trackerIssues(config, { env, adapterEnvs, createTracker, createRecords/all, warn })` builds the tracker with `createTracker(config.adapters.tracker, env)`, calls `open()`, filters out keys in the tracked map and returns `{ issues, partial }`. It never calls `checkStatuses()`. `partial` stays as the adapter set it (the filter only removes).
- `viewerActions` returns `trackerIssues` only when `config.adapters.tracker` is set (absent otherwise). The tracker is built per call (env is read fresh, a cheap object), not once at start, so a variable error is reported by the call and the viewer starts anyway. Errors: log the detail through the existing `warn`/`log` of `bernard view`'s terminal and rethrow a plain error the server maps to a generic 502.
- Records access: use the same `RecordsPort.all` the launch code uses (`options.createRecords`); check how `view.ts` passes it (`ViewerActionsOptions` already picks `createRecords`).

### Viewer
- `packages/viewer/shared/actions.ts`: `Actions.trackerIssues?: () => Promise<OpenIssues>` and export the `OpenIssues` type (re-exported from contracts).
- `packages/viewer/server/api.ts`: `GET /api/tracker-issues`: 404 `no tracker` when `actions?.trackerIssues` is absent (same style as `driving`), 200 with the list, 502 with `{ error: 'tracker unavailable' }` when it throws, never the message.
- `packages/viewer/src/api.ts`: `trackerIssuesQuery` (`staleTime` 60 s, `retry: false`, `refetchOnWindowFocus` off, no polling). The query's `enabled` follows whether the card shows (a `GET /api/actions` answer cannot say a tracker exists, so `Actions['pipelines']` payload gains `tracker: boolean`... decision below).
- `packages/viewer/src/components/new-run-card.tsx`: `ComboBox` (`allowsCustomValue`, `inputValue` = `feature`, `onInputChange` = `setFeature`, `onSelectionChange` puts the item's key in `feature`), `defaultFilter` = custom filter on `key + title + status` normalised (`normalize('NFD')`, strip combining marks, lowercase). Each item: key, truncated title, `status` as a second line. While loading, or on error, the field is a typable input (the ComboBox with no items); a short note «Liste des tickets indisponible» shows on error. `partial` shows «Liste partielle : saisissez la clé d'un ticket absent». On open (`onOpenChange(true)`), `refetch()` when the data is more than 60 s old; the query is fetched when the home page mounts. Submit still trims `feature` and sends it: pick-then-*Lancer* and free text go through one path; a pick does not submit. *Repartir de zéro* unchanged.
- `dev/simulated-actions.ts` (`pnpm dev:viewer`): no `trackerIssues` -> nothing changes (point 7).
- `packages/viewer/screenshots/fixture-server.ts`: only if it builds the actions type strictly; else untouched.

### Demo
- Stubs `demo/scripts/{github,jira,asana}-stub.mjs` answer the new reads: GitHub GraphQL `repository.issues` (with `projectItems` carrying the stub board's fields; a closed issue and a pull request in the seed to prove they are left out), Jira `POST /rest/api/3/search/jql` (JQL filter on `statusCategory != Done`, `nextPageToken`), Asana `GET /projects/<gid>/tasks` with sections. Their seeds gain open issues in varied statuses so the replay's own issue is among them (it is the one the replay tracks and the list drops).
- `demo/scripts/viewer.sh`: when `demo/.state/{jira,github,asana}` stub's variables exist from the app's config, start the stub (if not running) and export the variables the replay exports (tokens from `*_TOKEN_FILE`, URLs, project). To share the setup, move the per-tracker `export`/stub start lines out of `replay.sh` into a sourced `demo/scripts/tracker-env.sh` used by both (`viewer.sh` picks the tracker from the app's `factory.config.ts` as `replay.sh --resume` does), keeping the unset of `GITHUB_TRACKER_*` before.
- `demo/README.md`, under *What it shows*: a bullet on the list, how to see it (`pnpm demo:replay --tracker jira|github|asana`, then `pnpm demo:viewer`) and the check by the stubs' tests.

### Docs
- `packages/viewer/README.md` (*Nouveau run*, and the actions table row): the list, search on key/title/status, what is left out, the 500 cap and the partial note, freshness (home page open, field open when over a minute old, no polling), the fallback to a plain field, `GET /api/tracker-issues`.
- `docs/overlay/tracker.md`: `open()` per tracker, the status shown and the order (the ticket's table), and what the token must read: GitHub issues and the project board (`read:project`; classic `repo`), Jira browse-project permission on `JIRA_PROJECT` (Browse Projects; `read:jira-work`), Asana access to `ASANA_PROJECT` (tasks:read, projects:read, sections).
- `CONTEXT.md`: no new term needed ("tracker", "feature" exist); the glossary section `docs/glossary/work-units.md` is unchanged.

## Decisions
1. **How the card knows a tracker exists**: the `pipelines` payload of `GET /api/actions` is the only thing the card reads at mount; make it `{ names, defaultPipeline, tracker: boolean }` (`Actions.tracker`, true when `trackerIssues` is set) so the card queries the list only then. Chosen over probing the 404, which would log a failure on every project without a tracker.
2. **Status for GitHub** lists the field names of `statuses` across all events (deduplicated), not only one event's: the ticket says "the board fields that `statuses` names".
3. **Cap**: 500 enforced in the adapter (five pages of 100); `partial` true when another page exists. The filter of tracked keys is after the cap, so a partial list may be a bit under 500.
4. **Order** is the adapter's (GitHub/Jira last updated first, Asana project order); the card keeps it, filtering only.
5. **Tracker built per call**, never at viewer start: a missing variable does not stop `bernard view` and shows as the unavailable note; the `MissingVariablesError`/HTTP detail goes to the terminal through `warn`.
6. **Error leak**: the server answers a fixed message; the page never shows the detail (point 6).
7. **No `checkStatuses()`** in the list (a wrong mapping is the launch's refusal).
8. No new config field, no new ADR (ADR-0069 holds: `status` is a description).

## Checks, per acceptance criterion
1. **List, search** (key, title, status; case and accent insensitive): card test in `packages/viewer/test/new-run-card.int.test.ts` types a key, a title word with an accent, and `refinement team` and sees the narrowed items.
2. **What is listed**: adapter tests (`packages/cli/src/adapters/{github,jira,asana}/tracker.test.ts`) with a fake `fetch`: open only, pull requests left out, pagination across pages, the cap and `partial`, the status, an issue with none; action test (`packages/cli/test/viewer/...` beside the existing actions tests) for a feature's own key and a ticket's key left out, an unreadable record skipped with a warning, no tracker -> action absent.
3. **Picking** fills the field without launching; *Lancer* then calls `startRun` with that key: card test.
4. **Free text**: a slug and a key not in the list launch as before; *Repartir de zéro* with a tracked key: card test.
5. **Status per tracker**: the three adapter tests above (the ticket's table: GitHub joined board fields, Jira status name, Asana section).
6. **Never blocks**: card test types while the list is pending and on a failed list shows the note, the field still launching; API test (`packages/viewer/test/server/`) checks 502 with a fixed body that excludes the error message.
7. **No tracker / `dev:viewer`**: API test `no tracker` 404; the card test with `tracker: false` renders the plain field and makes no request; `simulated-actions.test.ts` unchanged.
8. **Freshness**: card test with fake timers: one fetch at mount, none when opening within a minute, one more when opening after 61 s, none polled.
9. **Demo**: stub tests in `packages/cli/test/demo/` (`jira-`, `github-`, `asana-` alongside the existing `*-creates-*` tests) call the new reads on the stubs; `demo/README.md` lists it.
10. **Docs**: the two files above are edited; `pnpm` doc checks (link checker, if the repo has one) pass.

Before a PR: `pnpm` lint, typecheck and tests as `CONTRIBUTING.md` lists.
