# Run viewer

A live page on a project's runs: the feature's steps, each ticket's graph of steps with every attempt and the subagents its session launched, the sessions' logs as they are written, the decisions taken without a human, the environments the runner worked in, and the XState machines and their snapshots. From `bernard view`, it also drives them: it starts a run, resumes one and answers what a ticket waits on.

A single-page app: Vite, React 19, TanStack Router and Query, HeroUI v3 on Tailwind CSS v4. A small Node API serves it the runs, read through the telemetry port ([IDR](../../docs/idr/telemetry-and-viewer.md#the-viewers-server)), and drives them through the actions `bernard view` hands it ([IDR](../../docs/idr/telemetry-and-viewer.md#driving-a-run)).

```sh
bernard view [--port 4321] [--cwd <project>]   # the built page, on the project's telemetry
pnpm dev:viewer                                 # from the factory's repo: Vite, on tmp/factory/runs or $BERNARD_RUNS
pnpm build                                      # the CLI, then this page into dist/viewer/
```

The package ships the page in `dist/viewer/`, which `bernard view` serves ([IDR](../../docs/idr/packaging-and-process.md#the-package)). From this repo's source, `pnpm bernard view` serves the `dist/viewer/` that `pnpm build` built, and warns when a file that build bundled changed since: a page built before a change of the trace's schema skips the lines it no longer parses. The build records those files, with a hash of each, in `dist/viewer-inputs.json`, which the package leaves out.

`bernard view` also serves the documentation site in `dist/docs/` under `/docs/` ([IDR](../../docs/idr/packaging-and-process.md#the-documentation)). The header's *Documentation* button opens it, and the site's *Run viewer* button comes back. `pnpm dev:viewer` proxies `/docs` to `pnpm dev:docs` on port 5173; `pnpm dev` runs both, live.

The page draws only the kind of diagram the orchestrator draws, `MERMAID_DIAGRAM`: the build drops Mermaid's other diagram types, its other layout engines and KaTeX (`mermaid-diagram.ts`), over 4 MB. Drawing another kind of diagram means allowing it there. The documentation site uses the same plugin.

## In development

`pnpm dev` and `pnpm dev:viewer` add a bar at the bottom of the page, which the build leaves out (`dev/`):

- *Lancer simulé*: the launches start no process. The simulated actions have no tracker, so *New run* shows the plain field. Each goes through the states of a real one, to the ending picked there: the run starts, the process fails, or one of the refusals. A launch that starts opens the latest run of its feature, if it has one. No run is stopped, and *Resume* and the answers to a wait are simulated launches too.
- No user is handed to the page, so its home page has no `My runs`: the `Started by` select stays.
- The project page shows the recorded project of `fixtures/viewer-run/project/project.json`, not this repo's, its dates moved to the last weeks (`dev/recent-dates.ts`): its features have no run to open.
- Variations of a component, to compare designs on the same runs: `varied('<subject>', Component)` shows `Component`, or the `dev/variations/<subject>/<name>.tsx` picked in the bar, whose default export takes the same props. A file added, changed or removed shows without a restart. Delete the variations once one is chosen.
- *planche*: every mood and state of Bernard side by side, as most of them need a live run to show on a page.

## Languages

The page speaks English and French: the reader's choice in the header's `EN | FR` switch, remembered in the browser, else the browser's language, else English. Its dates and numbers follow the language. This README and the docs quote its English texts. How a text or a language is added: [The viewer's texts](../../docs/idr/viewer-texts.md); `pnpm demo:viewer-languages` shows both.

## Bernard

The mascot says how a run stands, beside the words and never instead of them:

- `Bernard` draws him whole, with a `mood` from `components/bernard/looks.tsx`, and `working` while a run goes on.
- `Peek` draws his eyes above an edge, over the mark of a run that matters (`standingAt`) and on the step an actor stands at; `Watch` his two eyes alone, for something live, and `Loading` in the place of a spinner.
- `LaunchScene` winds his shell by one stretch for each step of a launch.

His motion stays low-tech (`bernard.css`): each part swaps two poses on a beat, so that he repaints a few times a second. He loops only while something goes on, and holds still under `prefers-reduced-motion`. A state is told by a shape too, never by a color alone.

## Screenshots

CI keeps the screenshots of the documentation in `docs/assets/screenshots/` current: the home page, a feature's page with its pipeline, a session's drawer open on its log, the run select open, an earlier run picked and the project page.

```sh
pnpm docs:screenshots                                  # builds the viewer, writes the seven PNGs
node packages/viewer/screenshots/shoot.ts --dry-run    # writes to a temp folder: fails only on an error, compares nothing
node packages/viewer/screenshots/shoot.ts --out <dir>  # writes to <dir>
node packages/viewer/screenshots/shoot.ts --shots <file> --out <dir>  # shoots the shots of <file> instead
pnpm --filter @bernard/viewer exec playwright install chromium   # once, for Chromium
```

- `screenshots/shoot.ts` serves the built viewer (`createApi`, `serve.ts`) on `fixtures/viewer-run/`, a trimmed recorded run, through `jsonlTelemetry`, and its `project/project.json` for the project page, drives Chromium through Playwright at a fixed viewport and scale with a frozen clock and no partial repaint, and compresses each PNG with `oxipng`. It starts no session and reads no token; the viewer it serves drives no run.
- A missing file of the fixture or a page that fails to load makes it exit non-zero.
- `--shots <file>` shoots the shots a file declares in place of the doc shots, such as the pages a ticket changed. The file is a JSON array, checked by `DeclaredShotsSchema` of `screenshots/shots.ts` (`screenshots/sample-shots.json` is one):

  ```json
  [
    {
      "name": "handoff",
      "route": "/features/{feature}?attempt={run}/ticket-02/implement-1",
      "ready": ["Resumes", "ticket-02: human-review"],
      "before": [{ "click": { "role": "tab", "name": "Handoff" } }, { "waitFor": { "role": "table", "name": "criteria" } }]
    }
  ]
  ```

  - `name`: the PNG's file name, `<name>.png`, in `[a-z0-9-]+`.
  - `route`: the page's path, from `/`. `{run}` and `{feature}` are replaced by the ids of the fixture's run.
  - `ready`: at least one text the page shows once loaded; the shot waits for each.
  - `before`: optional, the actions to take on the page, in order: `{ "click": { "role", "name" } }` or `{ "waitFor": { "role", "name" } }`, an element found by its ARIA role and accessible name (`page.getByRole`). After them, the shot waits until no animation runs.

  A file that is not JSON, an unknown action or role, or a `name` outside `[a-z0-9-]+` makes it exit non-zero with the reason, before it starts Chromium.
- The pixels come from the runner: CI regenerates them (`.github/workflows/screenshots.yml`), and only the runner's are committed. The `check` job on a pull request only runs the script; the `update` job on `main` commits `docs/assets/screenshots/` when one changed.

Node 24 and pnpm. The repository's `pnpm lint` and `pnpm typecheck` check it with the rest.

## What it reads

It reads through the project's telemetry:

- each run's identity, its feature, command, pid, start and `startedBy`, who started it, which the telemetry writes when the process opens the run: a run is listed from then;
- each run's trace, followed live, and once in full for a run another one resumed;
- the pipeline's XState machines and each actor's latest snapshot;
- a session's readable log, followed live, each tool call with its result beneath it, and its raw output, for the subagents it launched.

Runs that wrote no machines show none.

### Where an actor stands

Each `state` event of the trace carries the actor's `ActorView`. The viewer shows an actor through `standing(view, { driven })`, the rule `bernard status` applies (`@bernard/orchestrator/standing`), with `driven` true while the run is live: a running or queued step no run drives reads *left by the stopped run*, in the lane, on the home page and in the tab title, never *running*. A ticket with no actor at all stays idle. The pipeline's paths only place an actor on the machines and in its lane.

### A feature's marks on the home page

The *Features* column, and the card of a live feature, show the feature's own steps, its upstream then its downstream, as a row of marks: one per step as its pipeline declares it, a segment call counting as one, whichever of its steps runs. The steps on the way from the graph's `start` to its end by `onPass` always have one. Any other step, a detour or a step of the downstream, has one only once a run of the feature took it, after the step that ran before it. A step at whose gate the feature waits reads *waiting on a human*. A ticket queued for a workspace slot shows a dashed ring, with its place in its tooltip.

### Line times, last activity and slowness

The telemetry stamps each line of a session's readable log with the time it wrote it, `<ISO time> <line>` (`telemetry/src/log-stamp.ts`); the raw output and the trace carry no stamp. The drawer shows each line's time, `HH:MM:SS`, in front of it; a call paired with its result shows the call's time. A log written before the stamp existed has no times, and shows no activity: there is no fallback.

For each live attempt the server reads the log and gives the client two times, never durations:

- `lastActivityAt`, the time of the log's last stamped line;
- `waitingOn`, `{ tool, at }`, when the log's last line is a tool call nothing closed, a subagent's included.

The home card and the drawer's header say `waiting on Bash · 4 min`, or `last activity 3 min ago` when no call is pending.

A live attempt is compared to the passed attempts of the same step, in all the project's runs: the `step.end` events whose attempt passed, did not crash and lasted at least 5 s (a replayed attempt lasts near zero). With at least 5 of them, the step has a baseline, the median and the nearest-rank p90 of their durations. Past the p90 the attempt shows a `slow · 12 min (usual 5)` badge, past twice the p90 a red one; hovering it gives the median, the p90 and the number of attempts. A step with fewer than 5 passed attempts shows no badge.

## Run statuses

A run is `preparing` from its identity until it traces its pipeline (`run.pipeline`): it waits on the runner, the records or a workspace, and its latest `environment` event says what. It is then `running`, until it ends (`done`, `stalled`) or stops: a run silent for 15 minutes, or one that another run resumed, is `interrupted`. A `block` run is never listed: its trace stays readable by its id. Runs that have a pipeline keep the statuses they always had.

A trace an older Bernard wrote is read as any other, its parts tied to the pipeline left out when today's schema no longer reads them, never its line or its run (ADR-0075, `parseTraceLine` of `packages/contracts/src/record/trace.ts`):

- `run.start`, which opened a run in v0.1.0 and v0.1.1, opens it as `run.pipeline` does. Those versions kept no `run.json`: the telemetry takes the run's feature and start from that line, and its pid as 0.
- A pipeline today's schema refuses keeps its name and its harness. The run list shows the upstream steps its graph still gives, read as the records are, then the steps that ran; the run's page draws only the steps that ran, each lane in the order of its first attempts.
- A `state` line with no view gives the actor's paths, and a step line whose request no longer parses its step, its attempt and its outcome.
- What a run writes stays the strict `TraceEvent`; what reads a trace gets a `PastTraceEvent`.

## The orchestrator's work

The trace's `work.*` events tell what the orchestrator runs in a working copy between sessions ([IDR](../../docs/idr/telemetry-and-viewer.md#the-orchestrators-work)):

- a lane's chip names the work in flight on its current step, with its time in the queue or running: `implement: push ticket-08, queued 2 min`;
- the current step's card shows it apart from the attempt dots, `● ●  ◌ push`;
- the feature's lane shows its own work in flight the same way: its push, a ticket's landing, a workspace's release;
- an attempt's drawer adds `orchestrator`, the total of the work around the attempt, and on hover each piece, *before* and *after* the session, with its time in the queue and running, ok or ko;
- the sessions table adds *Before* and *After*, the totals of the work before and after each attempt's session, with the same detail on hover.

## What it drives

`bernard view` hands the viewer's server an actions object, `run` and `resume(event)`, as it hands it the telemetry ([IDR](../../docs/idr/telemetry-and-viewer.md#driving-a-run)). Each action starts the run in the feature's run session, the `tmux` session `run-<feature>` of its working copy, as `bernard run` does: the checkout with the local runner, the feature's workspace on Coder. The viewer then moves to the run it started.

Each action is a launch, listed under *Running* on the home page from the click until its process opens its run, with its stage and the last line of its log. Its entry opens the launch's page, `/launches/<launch>`, which *Resume* and a lane's buttons open at once: the checks of the tracker, the credentials and the runner, the wait in the queue for a workspace slot when the project's limit is reached, with its place, the preparation of the run host, the start of the run session, each with its time, and the run session's output as it is written, never the earlier output the feature's `progress.log` held as the run session started, nor the rest of it a Coder mirror copies after. The viewer finds the run by the pid of the run session's process and its feature, among the runs a feature's page shows. The page becomes the run's once the run is opened, where it reads `preparing` until its first pipeline is traced; a run in a Coder workspace, whose lock the viewer does not see, is shown once its pipeline is traced, the launch's page reading *Preparing the run* until then. A launch the page is not showing says when its run starts, with a link to it, or when it fails, with a link to its page; the toast closes with its link. A run session whose process ends before its run shows on the feature's page fails the launch: its page shows the exit code and the last lines of its log, and *Clear* forgets it. One whose process ends at once, with an error, refuses the launch at the start of the process, its checks done: the refusal quotes the last error its output names, from the line bernard starts with `✗ ` to the next blank line, else its last lines, and the page's log shows that output. Closing `bernard view` drops a launch whose run session has not started, whether queued, checking or preparing its run host, and prints `launch dropped: not started` on its terminal. Such a launch stays under *Running*, failed, until *Clear* or the feature's next launch. Next to a lane's buttons, *Starting…* opens the page of the launch that drives the feature. *New run* stays on the home page and clears as it asks for the launch, so the next feature can be launched while the checks of the first go on; each refusal shows under it, naming its feature, until the next launch.

| Action | CLI equivalent | Where |
| --- | --- | --- |
| *New run*: the pipeline, `defaultPipeline` preselected, then a slug or a tracker key, typed or picked among the tracker's open issues, and *Start from scratch* | `bernard run [-p] [--fresh]` | The home page |
| *Resume* | `bernard resume` | A run `interrupted`, or stalled with nothing waiting on a human |
| *Stop*, no confirmation | `kill <pid>` of the process holding the feature's lock | A live run, while a process drives its feature |
| *Approve* / *Request changes*, with the feedback | `--approve` / `--request-changes` | A lane at a gate, the feature's or a ticket's |
| *Mark as merged*, once the team merged the pull request | `--merged` | A lane at a gate that passes on its pull request's merge |
| *Retry*, next to the parking error or the block's reason | `--retry` | A lane parked as failed or blocked |
| *Retry from…*, a menu of steps next to *Retry* | `--retry --from <step>` | A ticket's lane parked as failed or blocked whose wait lists steps to retry from, never the feature's |
| *Answer*: one form, every question required, sent as one event | `--answer …` | A lane waiting for answers |

- What a lane waits on comes from its actor's snapshot, whose `waiting` the run writes as `bernard status` reads it: a gate shows only the events it takes.
- Only the newest run of a chain carries actions: an earlier run picked with `?run=` shows alone, with a banner leading to the feature's page, and a feature's page with no run picked becomes the new run's once a resume starts one. While a process drives the feature, the run is `running` and its buttons are off; a race gets the refusal of the feature's lock (ADR-0046). When that process holds the lock in this checkout, *Approve*, *Request changes*, *Mark as merged*, *Retry* and *Retry from…* stay on, and the note under them says the answer goes to it: the answer, checked as a resume's, is written to the feature's inbox, the action launches nothing, and the page follows the step leaving its wait as the process takes it within a tick. A run session on a remote run host, such as a Coder workspace, keeps every button off.
- An answer is checked against the feature's records, with `bernard resume`'s own refusal, whichever run is the newest: one a launch left empty included. An allowance is also refused for a path its step did not restore. It is checked before the checks of the tracker, the credentials and the runner, so a refusal touches no workspace, and shows on the launch's page, its checks failed. While a stopped run left a step running in the records, the resume it launches checks the answer, once it pushed what that run left.
- A stopped run whose feature another process took, `bernard resume` in a terminal or a launch of the viewer, reads *resuming* with that process, from the moment it holds the feature's lock, and its buttons are off. The page checks `/api/runs` every second until the new run starts, then shows it.
- On a pipeline whose feature is generated, such as `maintenance`, *New run* disables *Feature*, which reads *generated by Bernard*, and *Start from scratch*, and enables *Start*: the server names the feature as `bernard run` does, `<pipeline>-<date>` then `-2`, and refuses a launch with no feature on any other pipeline, whatever the page sent ([A feature Bernard names](../../docs/recipes/graphs.md#run-a-pipeline-with-no-feature-to-name)). The launch is listed under the pipeline's name until the server answers with the feature.
- With a tracker, the *Feature* field of *New run* lists the tracker's open issues, at most 500, in the tracker's order ([Pick the issue in the viewer](../../docs/overlay/tracker.md#pick-the-issue-in-the-viewer)): each its key, its title, and its status on a second line. Typing narrows the list to the issues whose key, title or status holds the text, case and accents aside. Picking one puts its key in the field and launches nothing: *Start* sends it as a typed key, and a slug or a key the list lacks is still typed and launched as before.
- The list leaves out the issues a feature tracks, its own or one of its tickets', read from the records of every feature: a record that cannot be read is skipped with a warning in `bernard view`'s terminal. When more than 500 issues are open, the field reads *Partial list: type the key of a missing ticket*.
- The list is read as the home page opens, and again as the field opens or takes the focus more than a minute after the last read; it is never polled. Until it is read, or when the tracker cannot be read, the field is a plain one, which then reads *Ticket list unavailable*: the terminal of `bernard view` says why, the page never. Without a tracker, the field is a plain one and the page asks for no list.
- *Start from scratch* asks for confirmation, naming the feature and what is lost. A run refused because the feature has a record offers to resume it or start it again.
- An action never prompts. Where the CLI would ask, for a credential or Coder's `--yes`, it refuses with the reason and the command to run, and it never pushes a Coder template.
- `bernard view` started at a terminal logs in to the harness as it starts, as `bernard run` does: it checks the credential, starts `claude setup-token` or `gh auth login` when it is missing or rejected, offers to save a pasted Claude Code token for the next runs, and the page's launches use what it got. A launch refused on a credential says to restart `bernard view` at a terminal.
- The write routes, `POST /api/run`, `POST /api/resume`, `POST /api/stop` and `POST /api/launches/<launch>/dismiss`, answer only a request from the viewer's own page, its `Origin`, with a JSON body, whose feature names a single folder. `GET /api/actions` gives the pipelines and whether the project has a tracker, `GET /api/tracker-issues` the tracker's open issues the list shows, with `partial` when more are open (404 without a tracker, 502 with a fixed message when the tracker cannot be read), `GET /api/launches` the launches, and `GET /api/driven` the features whose lock a live process holds, in the checkout or, for a run with no end, in its run session on the run host, which `POST /api/stop` signals the same way: each request names its launch with an id the page makes. `pnpm dev:viewer` hands simulated ones ([In development](#in-development)).
- On Coder, `bernard view` copies the runs folder of each running feature workspace every 2 seconds into the local one, so the viewer follows the runs that go on in the workspaces beside the local ones. A failed copy is a warning.
- The process the viewer starts gets `--checked`: the viewer just checked the tracker's workflow, the credentials and the runner's setup, so the process does not check them again, which spares a `claude -p` probe per launch.

## A session's log

The drawer filters the log as it is read (`src/run/log-filter.ts`, `src/components/log-panel.tsx`):

- a search, in the agent's text, the calls and their outputs, opens the outputs that match and marks each match;
- a button per kind the log holds, with its count: the agent's text, the failures, the subagents, then each tool, the most used first. Several add up, and a search looks only among them.

The filters stay while the *Handoff* tab is open.

## Resumed runs

`bernard resume` starts a new run, whose trace holds only what happens from then on. The API links it to the run it resumed, the latest earlier run of its feature, and the viewer shows the chain as one: the newest run's page has every attempt of every run of it, the *Resumes* card says where each run stopped and what `bernard resume` sent, and an earlier run picked with `?run=` shows its own trace alone, with the banner `Resumed by <run>`. A feature's page with no run picked follows the chain: once a newer run of it starts, the page becomes the newer run's, on the same tab. The run select lists `latest run`, which clears `run`, then every run of the feature, every chain included, newest first, each with who started it, or `unknown`, its start, duration, status and a `resume` chip when it resumed another.

## Pages

Every page is a URL, the drawer included:

- `/`: the runs in flight, each a tile that opens the feature's page, with its feature's step and ticket marks as the rows below show them, and a line per live session that opens its log: whose, the step and attempt, for how long, and the last tool call its log shows; then the other features, one row each, its name a link to its page: its upstream graph's steps, the step it is at highlighted (a review gate is marked by `gate`, not by a mode), and a mark per ticket, Bernard peeking from behind the one that matters, that run and the runs it resumed merged, the newest state winning. A run the latest one did not resume, such as an earlier start of the same feature, is left out. A feature reads by its slug, its name next to it, and a ticket by the title the `tickets` step returned, next to its id. A step's mark and a ticket's mark are links to the feature's page on their last attempt's session, so a failing log is one click away, and Tab reaches each of them; a run that names no feature has no row; then, under *Old features*, a row per feature with no run that an older Bernard recorded, from the `features` of `GET /api/project` that carry `past`, its name a disabled button. Each feature, in flight or not, names who ran it, its runs' `startedBy` comma-separated, first to run it first, or `unknown` when none of its runs names anyone. Above them, two filters, kept in the URL as `?mine=true` and `?by=<name>`, apply to the runs in flight and to the other features, the ten latest of which are shown once filtered:
  - `All | My runs`, `All` by default: `My runs` keeps the features its user ran at least once. The user is the git `user.name` of the shell running `bernard view`, then `USER`, then `unknown`, which `GET /api/factory` answers as `user`; a viewer handed no user, such as `pnpm dev:viewer`, omits it and shows no `My runs`;
  - `Started by`: `Everyone`, then the names found in all the runs, sorted, keeps the features that name ran at least once.

  A run with no `startedBy`, written before the name was recorded, shows as `unknown` under `All` only: neither `My runs` nor a name of `Started by` keeps it, and the select has no `unknown` option. When runs exist but the filters keep none, the page says *No run matches this filter.*; *No runs yet* is for a project with no run at all;
- `/project`: the project beside its runs, the page the top nav's *Project* link opens: its config (pipelines, ticket graphs with their diagrams, steps, the type of each adapter and no value of it) and its observability (totals, a table per step, a table per feature linking to its page), read from the project's records (ADR-0063), with a state and a date filter, the last 7 days by default, and a *Refresh* button, no polling. It reads `GET /api/project`, which takes `state` (repeated), `from` and `to` (`YYYY-MM-DD`, on the day a feature started): 400 on a value it does not know, 404 when the viewer was handed no project;
- `/features/<feature>`, with `?run=<run>` to pick a run: the pipeline, the resumes, the environments and the first three decisions, each its question and its answer, the *Decisions* card opening them all. A step that took decisions counts them, with how many wait on a human, and its counter opens the panel on that step. A step opens its last attempt's session, as its chip does, and a step under way shows how long its attempt has run, beside its dot, while the run is live;
- `/features/<feature>/attempts`: every attempt, newest first;
- `/features/<feature>/machines?actor=ticket-02`: an actor's machine, its active states highlighted, and its snapshot;
- every page: a footer with the version of the factory that serves it, from `GET /api/factory`, and, when a page breaks, what happened with a way back, instead of the raw error;
- `?attempt=<run>/<where>/<name>` on any of them opens an attempt's log, with its handoff once the step has ended: its *Handoff* tab shows a card per field of the handoff, a nested object as keys and values, an array of objects as a table, a value that is wholly an `http://` or `https://` URL as a link opening in a new tab wherever it sits, any other text as text, and anything nested below them folded, and its *Raw JSON* switch the exact JSON. A command step's attempt shows its raw output as the log, its duration and `exit <code>`, and asks for no subagents. The run comes first: each run numbers its attempts anew. `&tab=handoff` or `&tab=decisions` opens it on that tab, the log otherwise. *Input handoff* names the attempts whose handoff this one starts from (`src/run/attempt/input-attempts.ts`), whether or not its session read it: the failed attempts that sent the work to it, else the latest attempt that handed something off before it, its step's own when a human sent it back, one per lane after a parallel step, else the `tickets` step. Each is a button that opens that attempt on its *Handoff* tab, and the browser's Back returns. An attempt with none to show has no button. ← and → move between the step's attempts, Escape closes it. A session's *Decisions* tab lists the decisions the attempt took, with the same search and pills;
- `?decisions=true` on any of them opens the panel of the run's decisions, and `?decisions=ticket-01/implement` or `?decisions=feature/plan` that of one step's: a section per attempt, whose link opens it, with a card for each decision, its question, its answer, the agent's choice when a human changed it, why, the other options and its status. A select on the step, a pill per status and a search narrow them. The panel and its list (`src/components/decisions/`) are given the decisions and read no run themselves.

## Layout

- `shared/`: what the API returns beside the runs, and the actions it drives a run with (`actions.ts`), which the server and the page both read. The run list, the runs' summaries and what the page derives from them (features, resumes, slowness, a ticket's lane) are the telemetry's (`packages/telemetry/src/runs/`), as are the session log's line parser (`packages/telemetry/src/log-line.ts`) and the trace's events (`packages/telemetry/src/trace.ts`), named in `src/run/trace.ts`.
- `server/`: the API on the telemetry port (`api.ts`), a session's subagents (`subagents.ts`), a growing stream as server-sent events (`stream.ts`), and the server of the built page and of the documentation site that `bernard view` starts (`serve.ts`).
- `src/run/`: the run's view, derived from its trace (`derive.ts`) and followed live (`tail.ts`, `context.tsx`), and what it tells the viewer while the page is open: the tab's title and toasts (`notifications/notify.ts`, worded by `notifications/notification.ts`). The buttons each wait gets (`waits.ts`), and an action sent, then the run it started followed (`act.ts`).
- `src/routes/`: TanStack Router's file routes; its Vite plugin generates `src/routeTree.gen.ts`.
- `src/theme.css`: HeroUI's theme in Bernard's colors, light and dark; `src/theme.ts` picks one, the system's unless the viewer chose.
- `src/components/`: the lanes, chips, drawer, the actions and their dialogs (`actions.tsx`), a session's log, the Mermaid diagram, and Bernard, the factory's hermit crab, drawn from `docs/assets/bernard.svg`: he works while a run goes on.
- `src/index.css` and `src/motion.ts`: the motion, kept light: what loops (Bernard at work, a live dot) loops only while something goes on, pauses while the tab is hidden, stops offscreen, and nothing moves under `prefers-reduced-motion`.
