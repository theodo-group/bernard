# Follow a run

Set one environment variable and the spans of a `bernard run` appear in Jaeger, Grafana Tempo, Datadog or Honeycomb, one span tree per run ([IDR](idr/telemetry-and-viewer.md#the-otlp-export)). They are pushed live over OTLP/HTTP, beside the trace that `bernard view` reads back.

```sh
export OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318
bernard run expense-reports
```

- Nothing is configured in `.factory/`: the export is switched on by the standard OpenTelemetry variables, and off when they are unset.
- The run session reads them from the feature's working copy ([Where a run goes on](overlay/runner.md#where-a-run-goes-on)): on Coder, set them in the template, or forward them, `--forward OTEL_EXPORTER_OTLP_ENDPOINT`.
- The viewer shows the same events locally: its home page lists the runs, and a feature's page draws the pipeline of its latest run, a select picks another run of it, and a session's log opens in a drawer. Its *Project* page sums up the project in three tabs, the human interventions among its figures, and exports them (see [The project page](#the-project-page)).
- Each run names who started it, `startedBy` in its `run.json`: the git `user.name` of the person who typed `bernard run`, `bernard resume` or clicked in the viewer, then `USER`, then `unknown`. The command hands it to the run session in a forwarded variable, `BERNARD_STARTED_BY`, so a run hosted in a Coder workspace names the person, not the workspace's git identity, and a resume names who resumed. The viewer's home page shows, on each feature, everyone who ran it, first first, and filters on it: `Mes runs` keeps the features the person running `bernard view` ran, and `Lancé par` those a name ran. A run written before the name was recorded shows as `inconnu`, under `Tous` only ([the viewer](../packages/viewer/README.md#pages)).
- On Coder, `bernard view` copies the runs of the feature workspaces every two seconds, and lists them beside the local ones; a run whose workspace is gone is read from the `bernard/runs` branch ([below](#read-a-run-after-its-workspace-is-gone)). It serves before the first copy ends. With a local Coder, it starts the Coder first, as `bernard run` does, and warns when it cannot. A workspace whose agent is disconnected is skipped, with one warning that says how to restart it, and its runs stay as last copied.
- A session's log is copied from its step folder in the working copy, where the session writes its stream: the runner polls it every two seconds at most, whatever the supervisor ([IDR](idr/runner.md#supervisors-and-step-folders)). A resumed run that rejoins a step copies its whole stream once more, under the attempt's new id.

![The viewer's home page, listing the recorded runs.](assets/screenshots/home.png)

![A feature's page in the viewer, with its pipeline.](assets/screenshots/run.png)

![A step's session log, open in the drawer of the feature's page.](assets/screenshots/session.png)

The drawer's *Handoff* tab shows what the step handed off, one card per field, headed by its name:

- a nested object shows as keys and values, and an array of objects as a table;
- a boolean shows as a 🟢 *oui* or 🔴 *non* chip;
- a string that is wholly an `http://` or `https://` URL shows as a link, opened in a new tab; any other text, a `javascript:` URL or a URL inside a sentence included, stays text;
- anything nested below its own fields is folded, opened on click or with the keyboard;
- the *JSON brut* switch shows the exact JSON instead.

*Handoff d'entrée*, above the tabs, has a button per attempt whose handoff this one starts from, which opens it on its *Handoff* tab:

- the failed attempts that sent the work to it;
- else the latest attempt that handed something off before it, which is the step's own previous one when a human sent it back.

![A step's handoff in the drawer's Handoff tab: its criteria as a table, its checks as keys and values.](assets/screenshots/handoff.png)

## Read a run after its workspace is gone

On Coder, a run's folder lives in its feature's workspace, which is deleted once the feature is delivered. The `branch` telemetry adapter archives the trace first ([overlay](overlay/telemetry.md), [IDR](idr/telemetry-and-viewer.md#the-archive)):

- A run's folder is named after the UTC millisecond it starts and a random suffix, `20261028-145625185-3f9a1c`, so the names sort by start, and two runs started at once in two workspaces keep a folder each on the branch and in the viewer. A run written before the suffix keeps its name.
- Live writes still go to the run's folder, which `bernard view` copies while the run goes on.
- At each end of the run (`done`, `stalled`, `failed` or `interrupted`), after `run.end` is written, it commits `run.json`, `events.jsonl`, `machines.json` and `snapshots/` under `<run>/` on `bernard/runs` and pushes, retrying when the branch moved. Only then is the workspace deleted, or stopped when the run ended undone.
- Session and attempt logs are never archived: they can quote anything a session read. The archived lines are redacted with the run's secrets, and a secret found in the staged files refuses the commit, as for the records ([ADR-0042](adr/0042-how-secrets-are-kept-out-of-committed-records.md)).
- An archive that fails is said and traced as a warning. A delivered run then keeps its workspace; one that ended undone stops it all the same, and its disk keeps the trace.
- A run that fails while it prepares is archived too, and so is one a signal ends, under a 30 s ceiling. Any other archive has 2 min: past it, the run says so, and its workspace is kept or stopped as when the archive fails. The commit reads `run <run>: <feature> <status>`.
- The archive is committed from a clone per feature, `<scratch>/runs-archive/<feature>`, apart from the records' clone. A failed archive says `the run's trace is not archived on <branch>: <error>`.
- `bernard view` deletes nothing. It fetches the branch every 30 s, in a clone of its own, `<scratch>/runs-archive/view`, and restores the runs the runs folder lacks, or holds without their `run.end`, keeping their attempt logs. They list `done`, `stalled`, `failed` or `interrupted` from their own end, through the telemetry port as any run. The remote having no branch yet is no error; one that cannot be reached is a warning, said once.
- A run an older Bernard archived is listed as well, with its pipeline's name, its status, its steps and its tickets, even when today's schema no longer reads its pipeline ([ADR-0075](adr/0075-how-a-past-runs-data-is-read.md), [the viewer](../packages/viewer/README.md)).
- On Coder, a delivered run says `workspace <name> is deleted once this run has exited`: a detached process waits for the orchestrator's pid, waits 3 s more for the run session's exit file, then runs `coder delete`. Its only trace is `<scratch>/release-<name>.log`, where a failed delete shows. When the run is not archived, it says ``workspace <name> is kept: it holds this run's trace. Delete it with `coder delete <name> --yes` `` instead.
- On Coder, a run that ends `stalled`, `failed` or `interrupted` says `workspace <name> is stopped 30 min after this run has exited, unless a run drives its feature by then` and deletes nothing ([ADR-0082](adr/0082-what-a-run-that-ends-undone-leaves-running.md)): the same detached process waits for the orchestrator's pid, waits 30 min more, then runs `coder stop`. The viewer's last copy holds `run.end` by then. Its trace is `<scratch>/park-<name>.log`. Unarchived, the run warns `workspace <name> is stopped, never deleted: it holds this run's trace`.

## The project page

The viewer's *Project* link, `/project`, shows the project beside its runs, in three tabs, each at its own path. The page reads the project once for all three, and a *Refresh* button reads it again: the page does not poll.

- **Overview** (`/project`): the totals as cards (the tickets delivered; the human interventions, the features a human stepped into out of all of them, with the count of interventions under it; the first-pass rate, the share of the tickets delivered that no one stepped into, with the counts under it; the cost in USD, with the AI credits and the tokens under it; the mean time a run, over the attempts whose harness reported their duration, with the total under it), then a table per feature, each row a link to the feature's page, with its human interventions counted and named, and, folded under it, the features left out, each with its reason, then the [human interventions](#human-interventions) one by one, over time and per factory version, then the cost of each step in one unit at a time, USD or AI credits, and the time each step took.
- **Steps** (`/project/steps`): the **pipeline flow**, then a table per step (attempts, median time, tokens, cost, outcome, human interventions, the models it ran on). The flow draws the default pipeline, or another one picked: the upstream graph's steps once per feature, from its `start` to `DELIVER` with its review gates and detours, then each ticket graph's steps, each step with its step kind's icon, its model and effort, its runs, its median time and its outcome, its left edge coloured by the share of its first attempts not passed. A step's outcome is one bar that splits its first attempts, one per record, into those that passed first time, those that passed after a retry, and those not passed; each part has its mark (✓, ↻, ✗) and its percentage beside the colour, the not-passed part is hatched so that it does not rest on colour alone, and a legend above the flow names them.
- **Configuration** (`/project/config`): each port with its icon and the type of its adapter with its logo, never a URL, a token or any other value of its config, then the pipeline picked, the default one first: its upstream graph, each ticket graph with its description and its diagram, each step in it marked by its step kind (✨ AI, 💻 command, 👤 human) with a legend under it, then a table of its steps (graph, harness, model, effort, maximum attempts, prompt, skill or command, write scope).

Where the figures come from:

- They are read from the project's [records](overlay/records.md), over every feature the records hold.
- Cost in USD and in AI credits are each summed where a harness reports them and shown side by side, never converted. A feature or step with neither shows `–`.
- A feature that ended on its `report` step counts as done. One whose records hold a line nothing can read is left out, with the reason.
- A feature run by an older Bernard, on a pipeline this version cannot resume, is a row like the others and counts in the totals (IDR records-and-resume). Its records may hold no time or cost: the page says how many attempts have none. The home page lists it under *Anciennes features*, unless it has a run to show.

The filters sit above the tabs and hold across them, except *Configuration*, which they do not touch:

- **State** of a feature: `in progress`, `blocked` or `done`.
- **Dates**, on the day the feature started, the last 7 days by default. *7d*, *30d* and *90d* set the range to the last days, *All* clears it.
- **Use case** narrows every figure to one feature.
- **Step** narrows the human interventions only, since the other figures are per step already.

<details>
<summary>The API the page reads</summary>

- The page reads `GET /api/project`, which takes the same filters: `?reading=<id>&state=blocked&from=2026-11-01&to=2026-11-30&feature=PROJ-12&step=implement`, `state`, `feature` and `step` repeated for several.
- `reading` is required: the page opens one reading of the records, and a *Refresh* opens a new one. The records are read once per reading, and a filter only narrows what that reading holds.
- A missing reading, or a state or a date it does not understand, is refused with a 400.
- Only `bernard view` serves it: a viewer with no project answers 404.

</details>

![The overview of the viewer's project page: the filters, by step and use case among them, and the Export button, the totals as cards with the first-pass rate, then the table per feature with its human interventions.](assets/screenshots/project.png)

### Human interventions

A human intervention is a human event that stepped into the run, and each weighs one: a retry, an allowance, a block, answers that change a step's decisions or changes requested on a gate. Keeping every choice of a step's decisions is not one.

- **Only what the records hold**: what a human did outside the factory, a fix pushed by hand or a word on a pull request, is not counted.
- **Not counted**: a gate's approval and a merge, the pipeline's planned checkpoints; an `interactive` step, such as a plan written with a human, which is human by design; a finding, the controller steps' own report. A feature's block or retry counts once, not once more per ticket it reaches.
- **The step** of an intervention is the one its feature or ticket stood on when it landed, which the orchestrator writes on the event. An intervention recorded before the event carried its step shows an *unknown* step, never guessed.
- **One by one**: on *Overview*, a table with one row per intervention, the latest first, and one column per property: its date, what it was, the step, the ticket, the feature, its tracker key and title, and the factory version it ran. A row opens the feature's page, and the export's HTML page keeps the counts per use case and step.
- **Over time**: the interventions per ISO week or per month, a switch on the chart, for the step and use case the filters keep.
- **First-pass rate**: the share of the tickets delivered whose record holds no intervention, with the counts, `82%`, `9 of 11 tickets delivered with no one stepping in`, never a rate per run. An intervention on the feature, its block or its retry, taints no ticket. With no ticket delivered, it shows `–`.
- **Per factory version**: each run's `start` line records the factory it ran, the version of the core and the last commit touching `.factory/`, so an unrelated commit is no new version. *Factory versions* puts the figures of the version picked, its interventions, features, tickets, first-pass rate and first run, beside the version before it. A run recorded before the factory was written shows as `unknown`.

The *Export* button above the tabs downloads the human interventions with the filters of the page, as CSV or as an HTML page. The command writes the same file:

```sh
bernard interventions export --from 2026-11-01 --to 2026-11-30 --feature PROJ-12 --step implement --by week --format html --output interventions.html
```

- **`--from`, `--to`**: the features started within those days. **`--feature`**: a feature's name or tracker key, repeated for several. **`--step`**: the interventions on that step, repeated for several. Without them, every feature of the records.
- **`--format csv`**, the default: one row per period, use case and step, `period,tracker_key,title,step,interventions`, then a blank line and the first-pass rate, `first_pass_rate,tickets_clean,tickets_delivered`. **`--by`** sets the period, `week` or `month`, `month` by default.
- **`--format html`**: one static page with the first-pass rate, the use case × step table and the trend, its style and chart inline, with no script and no remote asset, so it pastes into a deck.
- **`--output <file>`** writes the file; without it, the export goes to the standard output.
- The button reads `GET /api/project/interventions.csv` and `GET /api/project/interventions.html`, which take the filters of `GET /api/project` and `by=week|month`, `month` by default.
- The export holds counts, rates, step ids, tracker keys and titles only: never a cost, a token, a prompt, a feature's input or any other content of the records.

## Switch it on

| Variable | What it does |
| --- | --- |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | The backend's OTLP/HTTP base URL. When set, the run's spans are exported to `<endpoint>/v1/traces`. |
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | The same switch, scoped to traces, and the full URL of the traces endpoint. It wins over the one above. |
| `OTEL_EXPORTER_OTLP_HEADERS` | The headers every export carries, `key=value` separated by commas: an API key, a tenant. |
| `OTEL_SERVICE_NAME` | The service the runs show under. Default: `bernard`. |
| `OTEL_RESOURCE_ATTRIBUTES` | The resource attributes every span carries, such as `deployment.environment=staging`. |

- With no endpoint set, nothing is loaded, no connection opens, and the run behaves as it does today.
- Only OTLP over HTTP with a JSON body is spoken, and `OTEL_EXPORTER_OTLP_PROTOCOL` is not read: a backend that takes protobuf only needs an OpenTelemetry collector in front.
- A backend that refuses the export never stops the run: the failure is said once, the run goes on, and the JSONL trace `bernard view` reads is written whatever happens.
- The run's last spans are flushed before the process exits, within five seconds. Past that the run exits anyway, and says that some may be missing.

## The run's spans

One run is one trace in the backend, and a resumed run is a new run, so a new trace, as it is in the viewer.

```
run expense-reports
├─ feature expense-reports
│  ├─ step tickets
│  │  └─ attempt 1
│  └─ ticket 02
│     ├─ step implement
│     │  ├─ attempt 1
│     │  │  ├─ work prepare
│     │  │  ├─ work checkpoint
│     │  │  ├─ work scope-check
│     │  │  ├─ work record
│     │  │  └─ work push
│     │  └─ attempt 2
│     └─ step validate
│        └─ attempt 1
└─ work land
```

| Span | Opens at | Ends at |
| --- | --- | --- |
| `run <feature>` | the run's start, the identity's `startedAt` | the run's end |
| `feature <feature>` | the run's start | the run's end |
| `ticket <id>` | the ticket's first event | the ticket is done, or the run ends |
| `step <id>` | its first attempt starts | the owner's next step starts, the ticket is done, or the run ends |
| `attempt <n>` | the attempt starts | the attempt ends |
| `work <kind>` | the work joins its working copy's queue, with a `start` span event when its turn comes | the work returns or throws |

<details>
<summary>The attributes of each span</summary>

- **`run <feature>`**: `bernard.feature`, `bernard.pipeline`, `bernard.harness`, `bernard.command` (`run` or `resume`: `bernard block` exports no spans), `bernard.run` (the run's id in the telemetry), `bernard.status` (`done`, `stalled`, `interrupted` or `failed`).
- **`feature <feature>`**: `bernard.feature`. Its children are the steps of the feature's upstream graph and its tickets.
- **`ticket <id>`**: `bernard.ticket`, `bernard.tracker_key` when the ticket has an issue, `bernard.graph`.
- **`step <id>`**: `bernard.step`, `bernard.attempts`, `bernard.outcome`, `bernard.failure_class`, `bernard.gate.decision` (`autonomous` or `human`) and `bernard.gate.decision.kind`.
- **`attempt <n>`**:
  - `bernard.attempt`, `bernard.step`, `bernard.step.kind` (`agent` or `command`), `bernard.attempt.id` (`<where>/<name>`, which names its log), `bernard.outcome` (`passed`, `failed`, `blocked` or `crashed`), `bernard.failure_class`, `bernard.error` on a crash.
  - On a lane's attempt, `bernard.step.lane_of` (the parallel step).
  - An agent step's attempt has `bernard.harness`; nothing of its prompt is an attribute.
  - A command step's attempt has, once it ended, `bernard.command.exit_code`, and no `bernard.harness`.
- **`work <kind>`**:
  - `bernard.work.kind` (`prepare`, `checkpoint`, `scope-check`, `restore`, `record`, `push`, `land`, `release` or `other`), `bernard.work.id`, `bernard.environment` (the working copy), `bernard.ticket`, `bernard.work.queued_ms`, `bernard.error` when it failed, `bernard.work.timed_out` when its git script ran past its time limit.
  - It is a child of the attempt it surrounds, else of the run ([IDR](idr/telemetry-and-viewer.md#the-orchestrators-work)). It shows once it has ended; its error's message is not an attribute (ADR-0042).

</details>

A failed, blocked or crashed attempt, a piece of work that failed, and a run that stalls, ends, fails or is interrupted, set the span's status to `ERROR`; `bernard.outcome` keeps the word.

A ticket's and an attempt's span carries `bernard.open` while it is open. The run's other events are span events on the innermost span open at the time, which a backend shows as logs:

| Span event | Attributes |
| --- | --- |
| `human` | `bernard.human_event`, also set on the span of the feature or the ticket it is about. |
| `state` | `actor`, `paths`, `view` (the actor's `ActorView` as the snapshot gives it: `running` and never `left`, which the readers' `standing` rule derives) |
| `tracker` | `bernard.tracker_key`, `bernard.tracker.event`, `bernard.tracker.status` |
| `environment` | `bernard.environment`, `bernard.environment.action` |
| `warning` | none: a warning's message is not an attribute (ADR-0042) |

A human event on a step sets `bernard.gate.decision` to `human` on its span instead of adding an event. A gate decided without a human sets it to `autonomous`, with `bernard.gate.decision.kind`.

## A ticket stuck in flight

OTLP carries a span once it ends, so a ticket that is still running would be invisible until it is done. Each ticket and attempt span is therefore exported the moment it opens, with `bernard.open = true` and no end time, and again when it ends, with the same span ID, which backends merge.

A ticket in flight is a `ticket <id>` span with `bernard.open = true`. An alert on one still open after N hours is the stuck-ticket alert. In Grafana, a TraceQL query such as:

```
{ name =~ "ticket .*" && span.bernard.open = true }
```

over the last four hours, alerting on a match whose start is older than your ceiling.

## Jaeger, on your machine

```sh
docker run -d --rm --name jaeger -e COLLECTOR_OTLP_ENABLED=true -p 16686:16686 -p 4318:4318 \
  jaegertracing/all-in-one:1.62.0
OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4318 bernard run expense-reports
```

The runs are at http://localhost:16686/search?service=bernard, one trace each. The [demo](../demo/README.md) does exactly this: `pnpm demo:replay` starts that container unless you name an endpoint of your own, and `pnpm demo:otel` replays a recorded trace into it and checks its API holds the tree above.

## Grafana Tempo, Honeycomb, Datadog

A hosted backend takes the same variables, with its key in the headers:

```sh
# Grafana Cloud: the OTLP endpoint and the base64 of "<instanceId>:<token>" of your stack
export OTEL_EXPORTER_OTLP_ENDPOINT=https://otlp-gateway-<region>.grafana.net/otlp
export OTEL_EXPORTER_OTLP_HEADERS="Authorization=Basic <base64>"

# Honeycomb
export OTEL_EXPORTER_OTLP_ENDPOINT=https://api.honeycomb.io
export OTEL_EXPORTER_OTLP_HEADERS="x-honeycomb-team=<your api key>"
export OTEL_SERVICE_NAME=bernard

# Datadog: the agent's OTLP/HTTP intake
export OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318
export OTEL_RESOURCE_ATTRIBUTES="deployment.environment=staging"
```

In CI, the key is a secret of the job, not a value in `.factory/`: the export is configured by the environment, so each project and each environment points its runs where it wants.

## What the records hold

The `result` and `crash` lines of a record carry, from the same measurement as the trace's `step.end`:

- `usage`: the attempt's duration, its tokens and its cost when the harness reports them, and its CPU time and peak memory with the machine that measured them (see [An attempt's machine usage](#an-attempts-machine-usage)).
- `model`: the model the session reports in its output, or, when it reported none, the one the driver resolved from the step's tier or `--model`. A step with no tier whose session reports nothing records none.
- `tier`: the step's model tier, when it sets one.
- `effort`: the effort the session ran with.

The trace's `step.start` carries the model the driver resolved and the tier.

`bernard optimise digest` profiles the lines per step, so `optimise` can challenge a step's model and effort ([IDR](idr/optimise.md#step-profiles)):

- `profiled`, the features the profiles cover: those whose records hold a model, which Bernard records since v0.1.4. The causes cover every feature of `features`;
- each step's `models`, `tiers` and `efforts`;
- `withoutUsage`, the attempts whose line holds no usage, and `withoutModel`, those whose line holds no model.
- `decisions`, the step's agent decisions, from the record's `decision` lines, each with its choice, its status, `taken-alone`, `confirmed` or `changed`, and a changed one's `answer` (ADR-0081): their `count`, and `keptShare`, `confirmed` over those a human settled, absent when none was. 4 decisions, 3 confirmed and 1 changed, give `{ count: 4, keptShare: 0.75 }`; a record written before decisions counts none.
- `machines`, the CPU time and the peak of memory of the step's attempts, their median and highest, one row per runner, platform and method, since figures measured by two methods never compare; each row counts its attempts `withoutMeasure`, and `withoutMachine` counts the attempts whose line holds no machine usage, every attempt of a record made before it was measured.

They hold numbers and names only, never a request, an output or an error (ADR-0042); a record without them still replays.

The digest also reads the `handoff.json` of each failed attempt, to split a failed code review by its findings, and the date of each feature's first line, to follow up the causes a past run acted on.

## An attempt's machine usage

On the Coder and the local runner, each attempt, a session or a command, records what it cost the machine it ran on, beside its duration ([IDR](idr/telemetry-and-viewer.md#machine-usage)):

- `cpuMs`: the CPU time, user and system, of the processes the attempt waited for, read with the shell's `times` once its command ended.
- `peakMemoryBytes`: the highest memory the attempt's processes held together, read every two seconds by a meter beside the command, and once more when it ends.
- `machine`: the `runner` (`coder` or `local`), the `platform` (`linux`, `macos` or `windows`) and the `method`, the meter that measured. It is there only with a figure.

What the meter counts:

- the attempt's launch script and every process it started;
- every process whose environment holds the attempt's `BERNARD_ATTEMPT`, so a server it detached with `setsid` counts too;
- never the orchestrator, the other attempts or the rest of the machine.

Each method counts differently, so figures are compared within one method only:

| Method | Platform | Counts | Misses |
| --- | --- | --- | --- |
| `pss-smaps` | Linux, Coder and local | the proportional set size of each process: a page shared by several processes is split among them | a spike shorter than two seconds |
| `footprint` | macOS, local | each process's own peak footprint, summed | memory a process released before another one peaked |
| none | Windows, local | nothing: the attempt has no figure | everything |

Known limits:

- A short spike between two readings is missed, except by `footprint`; the peak is a lower bound of what the attempt held.
- A container a step starts, such as a database, is not the attempt's process: only its client counts.
- The CPU time leaves out a process the attempt detached, and a process that outlived its parent without being waited for.
- A stopped or crashed attempt keeps the peak measured until then, and has no CPU time.
- A tool missing, a reading that fails or a platform with no meter gives no figure, never 0, and never changes the attempt's result or exit code.

Where the figures show:

- the viewer, for each attempt, and the run's peak, which sums the peaks of the attempts that overlap within one runner, platform and method: an upper bound, since attempts rarely peak together;
- the digest of `bernard optimise digest`, per step and per runner, platform and method ([above](#what-the-records-hold));
- `pnpm demo:machine-usage`, which runs a step that holds memory and prints its figures and the digest's rows.

## What is never exported

The spans carry names, ids, outcomes and failure classes only, because an OpenTelemetry backend is not local scratch, as a run's trace is:

- **Never exported**: a step's request, its handoff, its output or a crash's message, which can quote a secret (ADR-0042).
- A crashed attempt carries `bernard.error = true` and nothing of the error.
- A session's log and the handoffs stay where the telemetry port keeps them, for `bernard view`.
