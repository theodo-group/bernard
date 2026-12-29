# Pipeline

**Pipeline**:
One of a project's named pipelines: the ordered steps that take a feature from its specification to pull requests the team has reviewed, with its upstream steps, ticket graphs and gates. A config declares one or more, and the core ships two, `optimise` and `maintenance`; `bernard run --pipeline` picks one. Its `feature` says whether `bernard run` needs a feature from the caller, `required` by default, or makes a **Generated feature name** when none is given.
_Avoid_: workflow, flow

**Generated feature name**:
The name `bernard run` and the viewer's *New run* give a feature left out on a pipeline whose `feature` is `generated`, as `optimise` and `maintenance`: `<pipeline>-<YYYY-MM-DD>` on the UTC date, then `-2`, `-3`… past a name that has a record, records of its tickets, or a run holding it. It never touches the earlier feature of that name. `bernard run` prints it and asks nothing; a feature given is used as is, and `--fresh` needs one.
_Avoid_: auto name, default feature, dated feature

**Maintenance**:
The core's pipeline `maintenance`: its `scope` step, a command that collects the vulnerabilities to fix, the unresolved review threads and the changed files, and writes a hygiene ticket per batch of those files, the `maintenance-tickets` prompt in its `tickets` step, which adds a ticket for the vulnerabilities and one for the review comments when they have work, and its four ticket graphs, `vulnerabilities`, `review-comments`, `app-hygiene` and `test-hygiene`. Each graph starts with an agent step on a prompt of its own, which says how to fix it, and leaves the ticket's pull request open for the team. It looks back to the start of the last maintenance feature whose `tickets` step passed, its _lookback_, and brings back the files that feature's hygiene tickets left unread.
_Avoid_: cleaner, housekeeping, chore run

**Upstream graph**:
The steps of a feature before its tickets, `upstream` in a pipeline, written like a **Ticket graph** (IDR pipeline-graph). It leaves by `DELIVER`, which only its `tickets` step reaches and hands the tickets to the delivery, or by `DONE`, which follows an **Ending** and ends the feature with no ticket, no delivery and no **Downstream**, as an audit does. It has a `tickets` step if and only if it reaches `DELIVER`, and one without must reach `DONE`.
_Avoid_: planning phase, pre-delivery

**Step**:
A node of the pipeline, of one of five kinds: an agent step, a command step, a gate, a segment call or a parallel step. It runs a prompt in a harness session, with a typed input and a typed output (see _Agent step_), or a shell command (see _Command step_); in the ticket graph it is a gate, it calls a segment, or it runs lanes at once (see _Parallel step_). Its id is an identifier, built by parsing: see _Identifier_ in [work-units.md](work-units.md).
_Avoid_: phase, stage, task, station, loop, validation step, building block

**Agent step**:
A step that runs a harness session on its **Prompt**, as `agent(prompt, options)` writes it in a graph: `agent(implement(), { onPass: 'validate', model: 'deep' })`. Its options are its routes, its **Model tier**, its **Effort**, its handoff and the **Subagents** its session may launch. The driver writes the prompt's text when the session starts and hands it to the session; the record keeps the prompt's params only (ADR-0078).
_Avoid_: skill step, skill's step, AI step

**Step kind**:
What a step is, for the viewer's Pipeline tab and its project page: AI when a model runs it (an agent step, in a ticket graph or upstream), command when it is a command step, human when it is a gate or an upstream `interactive` step. The viewer shows one icon and tooltip per kind on each step, and a legend. A parallel step and a segment call have no kind.
_Avoid_: step type, step category

**Parallel step**:
A step of the ticket graph that lists _lanes_, steps declared in the graph, to run at once in the ticket's working copy, then joins them: it passes once every lane passed, and routes `onFail` when a lane failed, once the others ran to their end. Its `onFail` map is keyed by lane, and the first failed lane in the list picks the route. The write scopes of its lanes may not overlap.
_Avoid_: branch, fork, fan-out

**Lane**:
A step a parallel step runs. It takes no route of its own (no `onPass`, `onFail`, `onExhausted` or `maxFailures`, no `onChanges` on a gate), belongs to one parallel step, and nothing else routes to it, nor the graph's `start`. It may be an agent step or a command, be a gate, or call a segment, whose exits all lead back to the parallel step.
_Avoid_: branch, fork, thread

**Command step**:
A step that runs a shell command, or a script of the project's `.factory/scripts/`, in the ticket's working copy, with no harness session and no model. Its step result comes from the exit code, its handoff from an optional `result.json`; it is routed by `onPass`, `onFail`, `onExhausted` and `maxFailures` like an agent step, and runs under its write scope.
_Avoid_: script step, shell step, hook, deterministic step

**Launch**:
A run or a resume the viewer started, from the click until its process opens its run: the checks, a wait in the queue for a workspace slot when the limit is reached (its place shown), the preparation of the run host, then the start of its process. Closing `bernard view` drops a launch whose process has not started, and says so. The viewer finds the run by the pid of that process and its feature. It fails when its process ends before it opens a run.
_Avoid_: boot, startup

**Workspace limit**:
The most workspaces one person's runs hold at once on a project, the features' and the tickets' together, worktrees on the local runner and workspaces of the template on Coder: `maxWorkspaces` of `adapters.runner`, at least 2, 6 by default. A developer sets it for their machine in `.factory/factory.local.ts`; a run hosted in a Coder workspace gets it from its launch, in `BERNARD_MAX_WORKSPACES` (ADR-0083).
_Avoid_: concurrency, parallelism, quota, capacity

**Workspace slot**:
One unit of the **Workspace limit**, held by a workspace from just before it is created or started for a step until it is stopped or deleted. On the local runner it is a claim file under `<scratch>/slots/`, tied to the process that holds it, which a dead process frees; on Coder, a workspace of the template that `coder list` shows `pending`, `starting` or `running`. Not a **Slot** of the prompts ([factory-structure.md](factory-structure.md)).
_Avoid_: seat, lease

**Ticket reserve**:
The part of the **Workspace limit** only tickets may take, a third of it rounded down and at least 1: a feature's workspace starts only while the features would hold no more than the rest, and a ticket's on any free **Workspace slot**. It keeps features from filling the limit and waiting on each other's tickets.
_Avoid_: ticket quota, ticket pool

**Workspace queue**:
Where a workspace that finds no free **Workspace slot** waits, in order, until one frees. Each holder keeps its own: a ticket's wait is held by its feature's run, first in first out within that run, and a **Launch**'s by `bernard run`, `bernard resume` or the viewer that launched it, which take turns per checkout. Between runs on Coder, no order is kept.
_Avoid_: waiting list

**Queued**:
What an actor whose step waits in the **Workspace queue** is, with its place: `queued` beside `running` and `waiting` in its standing and its trace. The wait happens before its attempt starts, and counts neither as silence nor as a failure or a crash. A queued actor no process drives is **Left**. A trace written before the state was traced still reads.
_Avoid_: scheduled, throttled

**Run identity**:
What a run is, written by the telemetry port when its process opens it, before the harness's login, the runner's preparation and the records: its feature, its command (`run`, `resume` or `block`), its pid, its start time and `startedBy`, the name of who started it: the git `user.name` of the person who typed the command, then `USER`, then `unknown`. A command typed on a machine hands the name to the run session it starts in a forwarded variable, `BERNARD_STARTED_BY`, so a run hosted in a workspace with another git identity still names the person, and a resume names who resumed. A run written before the name was recorded has none: the viewer shows it as `unknown`, under `All` only. The viewer lists a run, and names its feature, from it. A run with an identity and no pipeline traced yet, not ended and not silent, is `preparing` while a process of its pid drives the feature.
_Avoid_: run header, run metadata

**Segment**:
A named sub-graph of steps in the `segments` of `.factory/pipelines.ts`, a pool global to every pipeline, that ticket graphs share. It has a `start` and named exits, and leaves only by an exit. The core ships three: `merge` and `ready-for-review`, the segments of the two endings (see _Ending_), which a project replaces by declaring a segment of the same name, and `optimise` (see _Optimise segment_), whose name a config may not declare.
_Avoid_: sub-pipeline, template, macro, include

**Optimise segment**:
The core's segment `optimise`: its `digest` command step, and its `optimise` agent step, which turn the records of the features that ended into changes to the project's `.factory/` and an `optimise.json` in each analysed feature's folder. The `optimise` pipeline ends its graph on `merge` and its downstream on `ready-for-review`, so a human merges the changes. A project calls it from its own graph, or runs it alone with the `optimise` pipeline.
_Avoid_: optimiser, retrospective, self-improvement

**Digest**:
What `bernard optimise digest` computes from the records of the features that ended and are not yet analysed: the causes across features, ranked, the most repeated first, each dated by its last occurrence and with a few samples of its evidence: an excerpt of the error, finding or feedback behind it, and the record that holds it whole; the follow-ups of the causes past runs acted on; and the usage profile of the steps, over the features whose records hold a model. It is the handoff of the `digest` step, bounded, and the `optimise` step reads it from the record.
_Avoid_: report, summary, retro

**Cause**:
What the digest counts across features, by its `key`, the same from one digest to the next: the failed attempts of a step by failure class (`failure:<step>:<failureClass>`), the failed attempts of a review by the `reviewer`, `category` and `rule` of their blocking and major findings (`review:<step>:<reviewer>:<category>[:<rule>]`), the crashes of a step, the steps that exhausted their failures and the change requests after a step. A failed review attempt is shared among the review causes of its findings, so the `count` of a review cause may be a fraction. The usage lens of the `optimise` prompt keys its causes `usage:<step>`.

**Follow-up**:
What the digest reports of a cause whose latest entry in an `optimise.json` is `changed` or `unproven`: the attempts of its step and its occurrences in the features run after its change merged, or after its `since`, and a verdict, `recurred`, `resolved`, `pending` or `expired`. An entry with any other action ends it.

**Segment call**:
A step of a ticket graph that runs a segment and wires each of its exits to a step of its own graph, `DONE` or `BLOCK`. The orchestrator runs each call as its own copy of the segment's steps.

**Handoff**:
The typed object a step produces for later steps, checked against the schema of the handoff with the step's name, or the one the step names, whatever prompt it runs. It holds every fact they act on.
_Avoid_: artifact, output, manifest

**Outcome**:
What the orchestrator branches on and logs once a step ran: its step result, failure class, error, decisions, from the `tickets` step the tickets, and from the feature's first step its slug.
_Avoid_: status, summary

**Answer**:
What a step's session ends with: its outcome and its handoff, constrained by the schema of its step's handoff. An answer that does not match it is a crash.
_Avoid_: response, final output

**Document**:
The Markdown a step produces for humans to read and edit, such as a feature's plan or its tickets.

**Interactive step**:
An upstream step a human runs in conversation with their harness, on the **Skill** it names, the one of the step's name by default.

**Autonomous step**:
A step the orchestrator runs headless. It never asks a human anything: it decides, and logs its decisions.

**Decision**:
A choice an agent step took that the request and the documents did not settle, logged in its outcome: the question, the choice, why, and the other options it weighed. Its status is *taken alone* while no human settled it, *confirmed* once a human kept the choice, and *changed* once a human answered otherwise, the answer recorded beside the choice. A pipeline's `decisions` policy says what one does: `block`, the default, parks the step until a human keeps them all or changes one; `decide-and-log` logs them taken alone and goes on. The `decisionThreshold` slot says which choices are worth logging. The record logs a gate a policy approved alone as a decision too (ADR-0081).
_Avoid_: open question

**Gate**:
A pipeline state where the orchestrator waits for a human decision, a document's review or a ticket's pull request. Upstream, a review is a gate step of the graph, such as `spec-review` after `spec`. Any gate passes when approved or merged. In a ticket graph or the upstream graph, a step marked `gate` that runs no session: approved or merged, it goes on; changes requested, it sends the ticket, or upstream the feature, to a step with the feedback when it names one, and otherwise leaves them to the team. A gate never merges: it observes the merge. `DONE` never follows a gate: to merge after a human, a graph writes `ready-for-review`, the gate, then `merge` (see _Ending_).
_Avoid_: checkpoint, approval step

**Inbox**:
A feature's folder of gate answers and retries, `<paths.scratch>/inbox/<feature>/`, one file per answer naming its ticket and the step that waits. While a process of the checkout drives the feature, `bernard resume` and the viewer write a gate's answer or a retry there instead of being refused, and that process takes it within a tick, sending and recording it as `bernard resume` would (IDR records-and-resume). It drives nothing: the feature's lock does.
_Avoid_: mailbox, queue

**Gate policy**:
A project's rule for a given gate, upstream or in a ticket graph: block until a human decides, or decide and log the decision.

**Step result**:
What a step returns: `passed`; `failed` when the step needs another try; `blocked` when another try is useless until something outside the step changes; not to be mistaken for a **Block**, which a human records. A crash, the error of a harness run or of the orchestrator's work around it, is not a step result: the progress and the trace tell it, and it counts as an attempt of its own, so that the rerun is the next attempt, with a handoff directory of its own, and never counts toward `maxFailures`.
_Avoid_: status

**Block**:
A human's event, recorded with its reason, that parks a ticket, or the feature, in a stopped run, whatever its steps were doing, unless it is out of failures and parked already. Blocking the feature parks its upstream step, or holds back its tickets and parks the ones that run, but not those blocked by hand. `retry` revives what a block parked, running the step again from scratch, or another run step of the ticket's graph with `--from`; an **Allowance** revives a ticket the same way. It is not the **blocked** step result, which a step returns, and it is not a failure. `bernard block` records it, and refuses a feature that another process drives.
_Avoid_: pause, hold, cancel, stop

**Failure class**:
A project-defined label on a failed result. A step of the ticket graph maps it to the step the failure goes to, and its session is told the classes its map names.
_Avoid_: error code, category

**Attempt**:
One run of a step: a harness session or a command, run by its supervisor, which writes its step folder that the runner polls ([IDR](../idr/runner.md#supervisors-and-step-folders)). Its result is kept in the pipeline state with its number and failure class, and its log and raw output in the telemetry, under its id `<where>/<name>`. A run resumed while an attempt ran rejoins it, under a new id, when it can; any other attempt left without a result is recorded as a crash and runs again. Its number is the next one of the step in the history, which the orchestrator chooses and the request carries. In the code the word names three things: the runner's `Attempt`, a `CommandAttempt` or an `AgentAttempt`, holds the attempt as an object while it runs, in memory only, and a rejoin builds a new one from its step folder; `SupervisedAttempt` is its process, as its supervisor starts, finds and stops it; `StepAttempt` is its line of the history, with its number and result.
_Avoid_: run log, transcript

**Orchestrator's work**:
What the orchestrator runs itself in a working copy, in the working copy's turn: preparing it, a checkpoint, the write scope's check, a restore, a record line, a push, a ticket's landing, a release. The trace tells each piece's kind, when it joined the queue, when its turn came and whether it ended ok or ko, never its script (IDR telemetry-and-viewer). The viewer counts it before or after the attempt it surrounds, and a ticket's landing and release, and the feature's own work, in the feature's lane.
_Avoid_: housekeeping, overhead, git ops

**Supervisor**:
What runs an attempt's process in its working copy, finds it again and stops it, as `adapters.runner.supervisor` names it ([IDR](../idr/runner.md#supervisors-and-step-folders)): `none`, the default, runs it attached to the run, a child that a stopped run takes with it; `tmux` runs it detached in a step session, which outlives the run. Whatever the supervisor, the attempt writes its step folder. A step's start stops what both supervisors left in its working copy.
_Avoid_: launcher, executor, job runner

**Step session**:
The `tmux` session an attempt runs in under the `tmux` supervisor, `step-<step>-<attempt>`, on its working copy's own `tmux` server: it outlives the run that started it.
_Avoid_: tmux job, background session

**Run session**:
What a feature's orchestrator runs in, apart from the command that started it: with the local runner and `supervisor: 'none'`, a process of its own; otherwise the `tmux` session `run-<feature>`, apart from the step sessions ([IDR](../idr/runner.md#the-run-session)). Its working copy is the checkout with the local runner, the feature's workspace on Coder. `bernard run` and `bernard resume` start it and return; it outlives the developer's terminal, and `bernard attach` follows it.
_Avoid_: background run, detached run

**Left**:
What a running step no process drives is: the attempt a stopped run left without a result, which a resume rejoins or runs again. `bernard status` and every page of the viewer show an actor through one rule, `standing`, which turns a running or **Queued** step no process drives into a left one: the viewer drives it by the run's status, the CLI by the process that holds the lock.
_Avoid_: stalled step, orphaned

**Rejoin**:
What a resumed run does with an attempt the stopped run left without a result: it reads the outcome the attempt left in its step folder, whatever its supervisor, or follows its step session while it runs, then records its result. An attempt it can do neither with, one attached to the stopped run among them, runs again as a crash.
_Avoid_: reattach, recover

**Step folder**:
Where an attempt writes, in its working copy, whatever its supervisor: `<scratch>/steps/<step>-<attempt>/`, with the script that starts it, its raw stream, its error output, its exit code once it ended, the supervisor that ran it, the peak memory and CPU time of its **Usage** and the method that measured them, and the checkpoint its write scope is checked against. A resumed run reads it to rejoin the attempt; a crashed attempt's is removed. A command's `result.json` is moved there once it ends.
_Avoid_: step directory, session folder

**Usage**:
What an attempt, a harness session or a command, used: its duration, which the runner measures, and the input and output tokens, the cost in dollars or the AI credits its harness reports. On the Coder and the local runner, the runner also measures its machine usage: `cpuMs`, the CPU time of the processes the attempt waited for, from the shell's `times` once it ended, and `peakMemoryBytes`, the highest memory its processes held together, which a **Meter** samples, with `machine`, the `runner`, `platform` and `method` that measured them. A field a harness or a meter cannot give is absent, never 0, and `machine` goes with a figure only. A measure never changes an attempt's result or exit code; a stopped or crashed attempt keeps the peak measured until then, and no CPU time. It is on the trace's `step.end` and on the `result` and `crash` lines of the record, with the model, the **Model tier** and the **Effort** of the session; the viewer and the demo's report sum it per ticket and per feature (IDR telemetry-and-viewer).
_Avoid_: cost, consumption, metrics

**Meter**:
How the runner reads the memory of an attempt's processes on one platform, chosen by a probe in the working copy as a **Supervisor** is, and named by the `method` of the figure: `pss-smaps` on Linux, the proportional set size of each process, which splits a shared page among the processes sharing it; `footprint` on macOS, each process's own peak; none on Windows, where an attempt has no figure. Every two seconds it sums the memory of the attempt's launch script, its descendants and the processes whose environment holds the attempt's `BERNARD_ATTEMPT`, the detached ones among them, and keeps the highest sum in the **Step folder**. It misses a spike shorter than its interval (except `footprint`), the containers a step starts and the orchestrator's own cost. Figures of two methods are never compared (IDR telemetry-and-viewer).

**Effort**:
The reasoning-effort setting of a step session: `low`, `medium`, `high`, `xhigh` or `max`. Claude Code only: set on a step as `effort`, or on a **Model tier** in `models.claudeCode.effort`, where the step's own wins; a project on Pi or Copilot refuses it, and a local `copilot` over a team on Claude Code ignores it. Unset, the harness's default applies. The record holds the effort a session ran with.
_Avoid_: thinking level, reasoning budget

**Model tier**:
How strong a model a step session runs on: `fast`, `balanced` or `deep`. Set on an agent step as `model`, or on a subagent, and mapped to a model per harness by `models` of the config. A step without one runs on the harness's default model. The record holds the tier of a step that sets one, and the model its session reports.
_Avoid_: model class, model size

**Record**:
A ticket's event log, or the feature's for its upstream steps, stored through the **Records port**, on the `bernard/records` branch by default, apart from the code's branches: the pipeline the run started with and, for the feature's, the slug of a feature branch named before it, every attempt and crash, the scope check a result is pending, and its end (the `scope` line), every human event (an **Allowance** included) and decision, and what each attempt wrote, with its secrets redacted, and the patch of the changes a step wrote outside its **Write scope** and the orchestrator restored (the attempt's `out-of-scope.patch`). A run resumes by replaying the records into fresh machines; `bernard status` replays them without running a step, read from the records port. A record only grows: a write starts from the committed record and is refused when it would remove a line.
_Avoid_: state file, snapshot, journal, trace

**Secret**:
The value of an env var the factory reads and marks secret, such as a harness's credential or a tracker's token, or one of a few built-in shapes: GitHub, AWS and Anthropic keys, private keys, JWTs. It never reaches a record or a handoff the factory commits.
_Avoid_: credential, token

**Redaction**:
Replacing a secret with `[REDACTED:<name>]` in each line and handoff of a record, before it is stored. A secret a session wrote in a file of the record, in a file's name, or in the slug that names the feature branch is not redacted: the write fails, naming the file and the rule, and nothing is stored.
_Avoid_: masking, scrubbing

**Trace**:
A run's telemetry events, one per line, as `bernard run` writes them through the telemetry port: every state the actors pass through, every step's request, outcome, handoff and usage, every decision and environment, and the orchestrator's work between sessions. The run viewer follows it. Unlike a record, it is not committed on a code branch and a run does not resume from it. With the `branch` telemetry adapter, a run's trace, minus its session logs, is archived on the `bernard/runs` branch when the run ends (IDR telemetry-and-viewer). With an OpenTelemetry endpoint set, the same events are also pushed as the run's spans (IDR telemetry-and-viewer); what such a backend calls a trace is that span tree, not this term.
_Avoid_: journal, record, run log

**Actor**:
A running pipeline machine, named `feature` for the feature's upstream steps or `ticket-<id>` for one ticket in its ticket graph. `bernard run` traces each actor's states and decisions, and keeps its latest snapshot in the telemetry.

**Finding**:
A defect a controller step reports in its handoff: a validation finding from `validate`, a review finding from `code-review`. The fixing step answers each one with a verdict.
_Avoid_: issue, comment, remark

**Verdict**:
The fixing step's ruling on one finding, in its handoff: `fixed`, `contested` with a proof, `deferred` for a minor or nit review finding, or `questioned` with the decision it logged to keep the code instead.
_Avoid_: resolution, status

**Contest**:
A verdict that the code is right, carrying a proof: a located citation or a concrete scenario. A contest the controller finds again is rejected and cannot be made twice; one nobody finds again stands, and reaches the human review.
_Avoid_: rebuttal, dispute, won't fix

**Write scope**:
The paths a step, a command step too, may change, set in the overlay and keyed by the step's id (a segment call's step is `<call>--<step>`). The orchestrator restores any other file the step changed, but those that match a git ignore rule, and fails the step, unless it returned `blocked`. The check runs after the session, as a step of its own: git calls that keep failing block the step with the git error, holding the session's outcome, and `bernard resume --retry` checks again with no second session.
_Avoid_: permissions, sandbox

**Fresh start**:
A human's event for one ticket, recorded as `fresh`, that sends it back to the start of its graph with nothing carried over but the attempts the record keeps: its failure counts, blocks, allowances and step states are forgotten, its working copy and branch are reset to its base branch, and its earlier step folders stay. The started tickets that depend on it, directly or not, go with it, after a confirmation; it is refused for a ticket in DONE or with a dependent in DONE. `bernard run <feature> -t <id> --fresh` sends it; it differs from `bernard run --fresh`, which clears every record of the feature.
_Avoid_: restart, reset, rerun

**Allowance**:
A human's event, recorded with the paths and who allowed them, that lets a ticket's steps write those paths besides their **Write scope**, then runs the parked step again as `retry` does. It holds for that ticket only, and changes neither the config nor the pipeline the run started with. `bernard resume --allow` records it, and puts back the files the orchestrator restored.
_Avoid_: exception, override

**PR review gate**:
A gate resolved by a human reviewing a pull request on the forge, whether the PR carries a document or code. Like any gate, a PR passes when approved or merged; a ticket's, which ends the factory's work on the ticket. Bernard does not read the merge on the forge yet: a human records it with `bernard resume --merged`. A ticket whose graph ends on `merge` has no PR to review: it lands on the feature branch itself, or on the base branch under `per-ticket`.
